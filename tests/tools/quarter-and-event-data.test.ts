/**
 * @fileoverview tests/tools/quarter-and-event-data.test.ts — observer and geocentric event data on both MCP surfaces.
 */
import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  FindEventsOutput,
  findEventsTool,
} from '@/mcp-server/tools/definitions/find-events.tool.js';
import {
  getMoonPhaseTool,
  MoonPhaseOutput,
} from '@/mcp-server/tools/definitions/get-moon-phase.tool.js';
import {
  getSkyPositionTool,
  SkyPositionOutput,
} from '@/mcp-server/tools/definitions/get-sky-position.tool.js';
import { initEphemerisService } from '@/services/ephemeris/ephemeris-service.js';

const sydney = { latitude: -33.8688, longitude: 151.2093, timezone: 'Australia/Sydney' };
const start = '2027-01-01';
beforeEach(() => initEphemerisService());

describe('eclipse directions', () => {
  it('includes the below-horizon end of the Sydney partial eclipse', async () => {
    const result = await runToolContract(findEventsTool, {
      event: 'solar_eclipse',
      start: '2030-11-01',
      ...sydney,
    });
    const [e] = FindEventsOutput.parse(result.structuredContent).events;
    expect(e).toMatchObject({
      kind: 'partial',
      local_visible: true,
      contact_altitudes_degrees: {
        total_begin: null,
        total_end: null,
        partial_end: expect.closeTo(-4.48, 2),
      },
    });
    expect(e?.contacts_local?.partial_end_local).toBe('2030-11-25T20:08:43+11:00');
  });

  it.each(['solar_eclipse', 'lunar_eclipse'] as const)(
    'matches the horizontal position at every %s contact',
    async (event) => {
      const result = await runToolContract(findEventsTool, {
        event,
        start: '2028-07-01',
        count: 2,
        ...sydney,
      });
      const records = FindEventsOutput.parse(result.structuredContent).events;
      expect(records).toHaveLength(2);
      for (const e of records) {
        expect(Object.keys(e.contact_azimuths_degrees!)).toEqual(
          Object.keys(e.contact_altitudes_degrees!),
        );
        for (const [phase, az] of Object.entries(e.contact_azimuths_degrees!)) {
          const time = e.contacts![`${phase}_utc`];
          if (time === null) {
            expect(az).toBeNull();
            expect(result.content[0]).toMatchObject({
              text: expect.stringContaining(`${phase} none`),
            });
            continue;
          }
          const position = await runToolContract(getSkyPositionTool, {
            ...sydney,
            body: event === 'solar_eclipse' ? 'sun' : 'moon',
            time,
          });
          const { horizontal } = SkyPositionOutput.parse(position.structuredContent);
          expect(az).toBeCloseTo(horizontal.azimuth_degrees, 4);
          expect(result.content[0]).toMatchObject({ text: expect.stringContaining(String(az)) });
        }
      }
      const global = await runToolContract(findEventsTool, { event, start, timezone: 'UTC' });
      const [first] = FindEventsOutput.parse(global.structuredContent).events;
      expect(first).not.toHaveProperty('contact_azimuths_degrees');
      expect(first).toHaveProperty('contacts_local');
    },
  );
});

it('projects the 2027 IMO table, including the cross-year Quadrantids', async () => {
  const result = await runToolContract(findEventsTool, {
    event: 'meteor_shower',
    start,
    count: 10,
  });
  const events = FindEventsOutput.parse(result.structuredContent).events;
  expect(events.map((e) => [e.shower_code, e.zhr, e.zhr_has_plus, e.calendar_edition])).toEqual([
    ['QUA', 80, true, 2027],
    ['LYR', 18, false, 2027],
    ['ETA', 50, false, 2027],
    ['SDA', 25, false, 2027],
    ['PER', 110, true, 2027],
    ['ORI', 20, false, 2027],
    ['LEO', 15, true, 2027],
    ['GEM', 150, false, 2027],
    ['URS', 10, false, 2027],
    ['QUA', 80, true, 2027],
  ]);
  expect(events[0]).toMatchObject({
    activity_start_date: '2026-12-28',
    activity_end_date: '2027-01-12',
  });
  for (const rate of ['80+', '110+', '15+', '150']) {
    expect(result.content[0]).toMatchObject({
      text: expect.stringContaining(`**ZHR:** ${rate} (IMO 2027)`),
    });
  }
});

it('uses Earth-center distances at the exact quarter instants on both tools', async () => {
  const timezone = 'Asia/Tokyo';
  const result = await runToolContract(findEventsTool, {
    event: 'moon_quarter',
    count: 7,
    start,
    timezone,
  });
  const moon = await runToolContract(getMoonPhaseTool, { time: start, timezone });
  const { events } = FindEventsOutput.parse(result.structuredContent);
  const { next_quarters } = MoonPhaseOutput.parse(moon.structuredContent);
  expect(events.map((e) => Math.round(e.distance_km!))).toEqual([
    406514, 382153, 357635, 392885, 402700, 375717, 363296,
  ]);
  expect(next_quarters).toHaveLength(4);
  for (const [i, q] of next_quarters.entries()) {
    const e = events[i]!;
    expect(q).toEqual({
      quarter: e.quarter,
      time_utc: e.time_utc,
      time_local: e.time_local,
      distance_km: e.distance_km,
    });
    expect(e.distance_au! * 149597870.7).toBeCloseTo(q.distance_km, 3);
    expect(e).not.toHaveProperty('calendar_edition');
    expect(e).not.toHaveProperty('zhr_has_plus');
    for (const call of [moon, result])
      expect(call.content[0]).toMatchObject({
        text: expect.stringContaining(String(q.distance_km)),
      });
    expect(result.content[0]).toMatchObject({
      text: expect.stringContaining(String(e.distance_au)),
    });
  }
});
