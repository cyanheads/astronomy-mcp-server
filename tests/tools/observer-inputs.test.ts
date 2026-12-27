/**
 * @fileoverview tests/tools/observer-inputs.test.ts — shared form defaults,
 * observer elevation and the offset attached to local timestamps.
 */
import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { findEventsTool } from '@/mcp-server/tools/definitions/find-events.tool.js';
import { getEphemerisTool } from '@/mcp-server/tools/definitions/get-ephemeris.tool.js';
import { getMoonPhaseTool } from '@/mcp-server/tools/definitions/get-moon-phase.tool.js';
import { getRiseSetTool } from '@/mcp-server/tools/definitions/get-rise-set.tool.js';
import { getSatellitePassesTool } from '@/mcp-server/tools/definitions/get-satellite-passes.tool.js';
import { getSkyPositionTool } from '@/mcp-server/tools/definitions/get-sky-position.tool.js';
import { listVisibleTool } from '@/mcp-server/tools/definitions/list-visible.tool.js';
import { initEphemerisService } from '@/services/ephemeris/ephemeris-service.js';
import { initHorizonsService } from '@/services/horizons/horizons-service.js';
import { initSatelliteService } from '@/services/satellite/satellite-service.js';

const location = { latitude: 47.6, longitude: -122.33 };
const time = '2027-01-01T12:00:00Z';

beforeAll(() => {
  vi.stubEnv('ASTRONOMY_DEFAULT_TIMEZONE', 'America/Denver');
  initEphemerisService();
  initHorizonsService('https://example.test/horizons', 5000);
  initSatelliteService('https://example.test/gp', 5000, 7200000);
  return () => vi.unstubAllEnvs();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('optional form fields', () => {
  it('reads blank options with a valid star, and keeps missing targets distinct', async () => {
    // Raw form values arrive before the framework repairs optional enums.
    const blanks: Record<string, string> = { body: '' };
    const star = { ...location, star: 'Sirius', ...blanks };
    expect(
      (await runToolContract(getSkyPositionTool, { ...star, time })).structuredContent,
    ).toMatchObject({ body: 'Sirius' });
    expect(
      (await runToolContract(getRiseSetTool, { ...star, start: time })).structuredContent,
    ).toMatchObject({ body: 'Sirius' });
    expect(
      (await runToolContract(getSkyPositionTool, { ...location, ...blanks })).structuredContent,
    ).toMatchObject({ error: { data: { reason: 'body_required' } } });
    blanks.body2 = '';
    expect(
      (await runToolContract(findEventsTool, { event: 'equinox', ...blanks, start: time })).isError,
    ).toBeFalsy();
  });

  it('uses the configured zone for an omitted or empty timezone and respects an explicit zone', async () => {
    for (const timezone of [undefined, '', 'UTC']) {
      const result = await runToolContract(getMoonPhaseTool, { time, timezone });
      const local = timezone === 'UTC' ? '2027-01-01T12:00:00+00:00' : '2027-01-01T05:00:00-07:00';
      expect(result.structuredContent).toMatchObject({ time_local: local });
      expect(result.content).toContainEqual({ type: 'text', text: expect.stringContaining(local) });
    }
  });

  it('sends the same Horizons query and continuation for empty date and step controls as for omitted ones', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(time));
    const csv =
      '$$SOE\n2027-Jan-01 12:00:00, , ,10,20,5,3,1.5,0,35,/L,22,45,\n2027-Jan-01 13:00:00, , ,11,21,5,3,1.6,0,36,/L,22,45,\n$$EOE';
    const send = vi.fn(async (_url: unknown) => new Response(csv));
    vi.stubGlobal('fetch', send);
    const input = { designation: '433;', limit: 1 };
    const baseline = await runToolContract(getEphemerisTool, input);
    expect(baseline.structuredContent).toMatchObject({
      notice: expect.stringContaining('2027-01-02'),
    });
    const empty = await runToolContract(getEphemerisTool, {
      ...input,
      start: '',
      stop: '',
      step: '',
    });
    expect(empty.structuredContent).toEqual(baseline.structuredContent);
    expect(empty.content).toEqual(baseline.content);
    expect(send).toHaveBeenCalledTimes(2);
    expect(String(send.mock.calls[1]?.[0])).toBe(String(send.mock.calls[0]?.[0]));
    expect(
      (await runToolContract(getEphemerisTool, { ...input, start: ' ' })).structuredContent,
    ).toMatchObject({ error: { data: { reason: 'invalid_time' } } });
    expect(send).toHaveBeenCalledTimes(2);
  });
});

describe('observer elevation in meters', () => {
  it.each([-500.01, 100000.01, -10000000, 1e300])(
    'rejects %s before computing or fetching',
    async (elevation) => {
      const fetch = vi.fn(async () => new Response('no elements', { status: 400 }));
      vi.stubGlobal('fetch', fetch);
      const observer = { ...location, elevation };
      for (const result of [
        await runToolContract(getSkyPositionTool, { ...observer, time, body: 'mars' }),
        await runToolContract(listVisibleTool, { ...observer, time }),
        await runToolContract(getSatellitePassesTool, { ...observer, norad_id: 25544 }),
        ...(await Promise.all(
          (['solar_eclipse', 'lunar_eclipse', 'meteor_shower'] as const).map((event) =>
            runToolContract(findEventsTool, { ...observer, event, start: time }),
          ),
        )),
      ]) {
        expect(result.structuredContent).toMatchObject({
          error: {
            data: {
              reason: 'invalid_elevation',
              recovery: { hint: expect.stringContaining('meters') },
            },
          },
        });
        expect(result.content).toContainEqual({
          type: 'text',
          text: expect.stringContaining('invalid_elevation'),
        });
      }
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it.each([-500, -430, 0, 100000])(
    'allows %s on computations that use the observer',
    async (elevation) => {
      const observer = { ...location, elevation };
      expect(
        (await runToolContract(getSkyPositionTool, { ...observer, time, body: 'mars' })).isError,
      ).toBeFalsy();
      expect((await runToolContract(listVisibleTool, { ...observer, time })).isError).toBeFalsy();
      expect(
        (
          await runToolContract(findEventsTool, {
            ...observer,
            event: 'meteor_shower',
            start: time,
          })
        ).isError,
      ).toBeFalsy();
    },
  );

  it('ignores unused elevations and preserves incomplete observer errors', async () => {
    const input = { event: 'lunar_eclipse', elevation: 1e9, start: time } as const;
    expect((await runToolContract(findEventsTool, input)).isError).toBeFalsy();
    expect(
      (await runToolContract(findEventsTool, { ...input, ...location, event: 'equinox' })).isError,
    ).toBeFalsy();
    expect(
      (await runToolContract(findEventsTool, { ...input, latitude: 10 })).structuredContent,
    ).toMatchObject({ error: { data: { reason: 'incomplete_observer' } } });
  });
});

describe('historical local clocks', () => {
  it.each([
    ['1912-04-15T02:20:00Z', 'Europe/Dublin', '1912-04-15T01:55:00-00:25'],
    ['1930-01-01T00:00:00Z', 'America/St_Johns', '1929-12-31T20:29:00-03:31'],
    ['1960-06-01T12:00:00Z', 'Africa/Monrovia', '1960-06-01T11:15:00-00:45'],
    ['1905-01-01T00:00:00Z', 'Asia/Kolkata', '1905-01-01T05:21:00+05:21'],
    [time, 'Asia/Kathmandu', '2027-01-01T17:45:00+05:45'],
  ])('preserves %s in %s', async (instant, timezone, expected) => {
    const result = await runToolContract(getMoonPhaseTool, { time: instant, timezone });
    expect(result.structuredContent).toMatchObject({ time_local: expected });
    expect(result.content).toContainEqual({
      type: 'text',
      text: expect.stringContaining(expected),
    });
    expect(Date.parse(expected)).toBe(Date.parse(instant));
  });
});
