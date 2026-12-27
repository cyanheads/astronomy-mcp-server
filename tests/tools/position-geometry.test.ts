/**
 * @fileoverview Apparent directions, angular sizes and transit measurements through both MCP surfaces.
 * @module tests/tools/position-geometry.test
 */
import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { Body, DefineStar, Equator, Observer } from 'astronomy-engine';
import { beforeAll, describe, expect, it } from 'vitest';
import { getRiseSetTool, RiseSetOutput } from '@/mcp-server/tools/definitions/get-rise-set.tool.js';
import {
  getSkyPositionTool,
  SkyPositionOutput,
} from '@/mcp-server/tools/definitions/get-sky-position.tool.js';
import {
  ListVisibleOutput,
  listVisibleTool,
} from '@/mcp-server/tools/definitions/list-visible.tool.js';
import { initEphemerisService } from '@/services/ephemeris/ephemeris-service.js';
import { expectExactCarried } from '../helpers/content-parity.js';

const seattle = { latitude: 47.6, longitude: -122.3, elevation: 50 };
const denver = { latitude: 39.7392, longitude: -104.9903 };
const m31 = { ra_hours: 0.7123, dec_degrees: 41.269 };
const time = '2026-12-27T08:00:00Z';
const start = '2027-02-20T00:00:00Z';

beforeAll(() => initEphemerisService());

function text(result: Awaited<ReturnType<typeof runToolContract>>) {
  return result.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n');
}

describe('apparent sky positions', () => {
  it('keeps mean radii on body cards and the existing Sun, Moon, Venus and Pluto widths', async () => {
    for (const [body, radius, diameter] of [
      ['sun', 695700, 1950.66425],
      ['moon', 1737.4, 1985.27236],
      ['venus', 6051.8, 27.00189],
      ['pluto', 1188.3, 0.08971],
    ] as const) {
      const result = await runToolContract(getSkyPositionTool, { ...seattle, body, time });
      expect(result.structuredContent).toMatchObject({
        body_metadata: { mean_radius_km: radius },
        angular_diameter_arcsec: expect.closeTo(diameter, 5),
      });
    }
  });

  it.each([
    ['saturn', 17.849, 58232],
    ['jupiter', 42.285, 69911],
    ['uranus', 3.791, 25362],
    ['neptune', 2.282, 24622],
    ['mars', 9.842, 3389.5],
    ['mercury', 4.662, 2439.7],
  ] as const)('uses the equatorial width of %s', async (body, width, mean) => {
    const result = await runToolContract(getSkyPositionTool, { ...seattle, time, body });
    const position = SkyPositionOutput.parse(result.structuredContent);
    expect(position.angular_diameter_arcsec).toBeCloseTo(width, 3);
    expect(position.body_metadata?.mean_radius_km).toBe(mean);
    expectExactCarried(text(result), position.angular_diameter_arcsec!);
  });

  it('reports apparent ecliptic coordinates through the longitude wrap and on the same scan', async () => {
    const input = { ...seattle, time: '2027-03-20T20:24:43Z' };
    const list = await runToolContract(listVisibleTool, { ...input, min_altitude: -90 });
    const rows = ListVisibleOutput.parse(list.structuredContent).bodies;
    for (const body of ['sun', 'jupiter', 'moon', 'saturn'] as const) {
      const result = await runToolContract(getSkyPositionTool, { ...input, body });
      const position = SkyPositionOutput.parse(result.structuredContent);
      const row = rows.find((b) => b.body === body)!;
      expect(row.angular_diameter_arcsec).toBe(position.angular_diameter_arcsec);
      expect(row.ecliptic).toEqual(position.ecliptic);
      // Reference from the apparent RA/Dec rotated by the date's true obliquity.
      if (body === 'sun') expect(row.ecliptic.longitude_degrees).toBeCloseTo(359.99924803, 7);
      if (body === 'jupiter') expect(row.ecliptic.longitude_degrees).toBeCloseTo(137.84013272, 7);
      if (body === 'moon') expect(row.ecliptic.longitude_degrees).toBeCloseTo(159.39847747, 7);
      for (const value of Object.values(row.ecliptic)) {
        expectExactCarried(text(result), value);
        expectExactCarried(text(list), value);
      }
    }
  });

  it.each([-80, 0, 100])('advances HIP 71683 by %i Julian years from J2000', async (years) => {
    const date = new Date(Date.UTC(2000, 0, 1, 12) + years * 365.25 * 86400000);
    const input = { ...seattle, time: date.toISOString() };
    const detail = await runToolContract(getSkyPositionTool, { ...input, star: 'Alpha Centauri' });
    const list = await runToolContract(listVisibleTool, {
      ...input,
      include_stars: true,
      min_altitude: -90,
    });
    const position = SkyPositionOutput.parse(detail.structuredContent);
    const row = ListVisibleOutput.parse(list.structuredContent).bodies.find(
      (b) => b.body === 'Rigil Kentaurus',
    )!;
    expect(row.equatorial).toEqual(position.equatorial);
    expect(row.angular_diameter_arcsec).toBeNull();
    expect(row.moon_separation_degrees).toBe(position.moon_separation_degrees);
    // I/311 proper motions, east and north in milliarcseconds/year, independent of the bundled row.
    DefineStar(
      Body.Star8,
      14.6601 - (years * 3679.25) / (54e6 * Math.cos((-60.8356 * Math.PI) / 180)),
      -60.8356 + (years * 473.67) / 3.6e6,
      4.4,
    );
    const expected = Equator(Body.Star8, date, new Observer(47.6, -122.3, 50), true, true);
    expect(row.equatorial.ra_hours).toBeCloseTo(expected.ra, 10);
    expect(row.equatorial.dec_degrees).toBeCloseTo(expected.dec, 10);
  });

  it('resolves mixed separators for common names, symbols, abbreviations and multiword genitives', async () => {
    for (const [star, body] of [
      ['__rigil-_kentaurus', 'Rigil Kentaurus'],
      ['α-Cen', 'Rigil Kentaurus'],
      ['Alpha_Canis-- Majoris', 'Sirius'],
      ['Beta-Orionis', 'Rigel'],
    ] as const) {
      const out = await runToolContract(getSkyPositionTool, { ...seattle, time, star });
      expect(out.structuredContent).toMatchObject({ body });
      expect(text(out)).toContain(body);
    }
    const out = await runToolContract(getRiseSetTool, { ...seattle, start, star: 'alpha_cen' });
    expect(out.structuredContent).toMatchObject({ body: 'Rigil Kentaurus' });
    const miss = await runToolContract(getRiseSetTool, {
      ...seattle,
      start,
      body: 'sun',
      star: '_--',
    });
    expect(miss.structuredContent).toMatchObject({
      error: {
        data: { reason: 'star_not_found', catalog_stars: expect.arrayContaining(['Sirius']) },
      },
    });
  });

  it('measures topocentric separation even if the Moon is filtered from the scan', async () => {
    const input = { ...denver, time: '2027-02-20T07:16:46.751Z' };
    const result = await runToolContract(getSkyPositionTool, { ...input, body: 'mars' });
    const pos = SkyPositionOutput.parse(result.structuredContent);
    expect(pos.moon_separation_degrees).toBeCloseTo(9.742758134, 8);
    expectExactCarried(text(result), pos.moon_separation_degrees!);
    const list = await runToolContract(listVisibleTool, {
      ...input,
      min_altitude: -90,
      include_stars: true,
    });
    const rows = ListVisibleOutput.parse(list.structuredContent).bodies;
    for (const row of rows) {
      if (row.body === 'moon') {
        expect(row).not.toHaveProperty('moon_separation_degrees');
      } else {
        expect(row.moon_separation_degrees).toBeGreaterThanOrEqual(0);
        expect(row.moon_separation_degrees).toBeLessThanOrEqual(180);
        expectExactCarried(text(list), row.moon_separation_degrees!);
      }
    }
    const day = await runToolContract(listVisibleTool, { ...denver, time: '2027-02-20T19:00:00Z' });
    const daytime = ListVisibleOutput.parse(day.structuredContent).bodies;
    expect(daytime.some((b) => b.body === 'moon')).toBe(false);
    expect(daytime.find((b) => b.body === 'sun')?.moon_separation_degrees).toBeGreaterThan(150);
  });
});

describe('fixed J2000 targets', () => {
  it('returns apparent directions without exposing the internal slot distance', async () => {
    const result = await runToolContract(getSkyPositionTool, {
      ...denver,
      ...m31,
      time,
      star: ' ',
    });
    const pos = SkyPositionOutput.parse(result.structuredContent);
    expect(pos.body).toBe('RA 0.7123h Dec +41.2690° (J2000)');
    expect(pos).not.toHaveProperty('body_metadata');
    expect(pos.equatorial.distance_au).toBeNull();
    expect(pos).toMatchObject({
      magnitude: null,
      angular_diameter_arcsec: null,
      phase_angle_degrees: null,
      illuminated_fraction: null,
    });
    expect(pos.equatorial.ra_hours).not.toBe(m31.ra_hours);
    expect(text(result)).toContain(pos.body);
    expect(text(result)).toContain('dist unavailable');
    expectExactCarried(text(result), pos.moon_separation_degrees!);
  });

  it('retains input precision when rounding would advertise an invalid right ascension', async () => {
    const result = await runToolContract(getSkyPositionTool, {
      ...denver,
      time,
      ra_hours: 23.999999,
      dec_degrees: -0.000001,
    });
    expect(result.structuredContent).toMatchObject({
      body: 'RA 23.999999h Dec -0.000001° (J2000)',
    });
    expect(text(result)).toContain('RA 23.999999h Dec -0.000001° (J2000)');
  });

  it('preserves the point, height and cycle boundaries on continuation', async () => {
    const input = {
      ...denver,
      ...m31,
      start: '2026-12-28T00:00:00Z',
      elevation: 1600,
      height_above_horizon: 1200,
    };
    const result = await runToolContract(getRiseSetTool, { ...input, count: 32 });
    const page = getRiseSetTool.output.parse(result.structuredContent);
    expect(page.events).toHaveLength(31);
    expect(page.events[0]?.transit_altitude_degrees).toBeCloseTo(88.3, 1);
    expect(page.events[0]).not.toHaveProperty('twilight');
    expect(text(result)).toContain('RA 0.7123h Dec +41.2690° (J2000)');
    const resume = /Re-call with start (\S+) and count 1/.exec(text(result))![1]!;
    const next = await runToolContract(getRiseSetTool, { ...input, start: resume });
    const event = RiseSetOutput.parse(next.structuredContent).events[0]!;
    expect(Date.parse(event.transit_utc!) - Date.parse(page.events[30]!.transit_utc!)).toBeCloseTo(
      86164091,
      -3,
    );
  });

  it.each([
    [{ ra_hours: 0 }, 'incomplete_coordinates'],
    [{ dec_degrees: 0, star: 'Sirius' }, 'conflicting_target'],
  ] as const)(
    'returns the declared recovery for %o on both rise/set surfaces',
    async (target, reason) => {
      const result = await runToolContract(getRiseSetTool, { ...denver, start, ...target });
      const hint = getRiseSetTool.errors!.find((entry) => entry.reason === reason)!.recovery;
      expect(result.structuredContent).toMatchObject({
        error: { data: { reason, recovery: { hint } } },
      });
      expect(text(result)).toContain(hint);
      expect(text(result)).toContain(reason);
    },
  );

  it.each([-90, 0, 90])('supports zero RA and declination %i', async (dec_degrees) => {
    const result = await runToolContract(getRiseSetTool, {
      ...denver,
      ra_hours: 0,
      dec_degrees,
      start,
      count: 2,
    });
    const events = RiseSetOutput.parse(result.structuredContent).events;
    expect(events[1]!.transit_utc).toBeTruthy();
    if (dec_degrees) {
      expect(events[0]!.rise_utc).toBeNull();
      expect(events[0]!.transit_utc).toBeTruthy();
    } else {
      expect(events[0]).toMatchObject({
        rise_utc: null,
        transit_utc: null,
        transit_moon_separation_degrees: null,
        transit_moon_illuminated_fraction: null,
      });
      expect(events[0]).not.toHaveProperty('transit_magnitude');
    }
  });

  it.each([
    [{ ra_hours: 0 }, 'incomplete_coordinates'],
    [{ dec_degrees: 0 }, 'incomplete_coordinates'],
    [{ ra_hours: 0, body: 'mars' }, 'conflicting_target'],
    [{ ...m31, star: 'Toliman' }, 'conflicting_target'],
    [{ ...m31, ra_hours: 24 }, 'invalid_arguments'],
    [{ ...m31, ra_hours: -1 }, 'invalid_arguments'],
    [{ ...m31, dec_degrees: 91 }, 'invalid_arguments'],
    [{ ...m31, dec_degrees: -91 }, 'invalid_arguments'],
  ] as const)('rejects %o with %s', async (target, reason) => {
    const result = await runToolContract(getSkyPositionTool, { ...denver, ...target, time });
    expect(result.structuredContent).toMatchObject({ error: { data: { reason } } });
    if (reason !== 'invalid_arguments') {
      const hint = getSkyPositionTool.errors!.find((e) => e.reason === reason)!.recovery;
      expect(text(result)).toContain(hint);
    }
  });
});

describe('observing conditions at transit', () => {
  it.each([
    { body: 'mars' },
    { body: 'pluto' },
    { body: 'moon' },
    { body: 'sun' },
    { star: 'Alpha Centauri' },
    m31,
  ] as const)('matches sky positions for %o', async (target) => {
    const series = await runToolContract(getRiseSetTool, { ...denver, ...target, start, count: 3 });
    const { events } = RiseSetOutput.parse(series.structuredContent);
    expect(events.some((event) => event.transit_utc !== null)).toBe(true);
    for (const event of events) {
      const time = event.transit_utc;
      if (!time) continue;
      const line = text(series)
        .split('\n')
        .find((l) => l.includes(time))!;
      if ('body' in target && target.body === 'sun') {
        expect(Object.keys(event).filter((k) => k.startsWith('transit_'))).toEqual([
          'transit_utc',
          'transit_altitude_degrees',
        ]);
        continue;
      }
      const detail = await runToolContract(getSkyPositionTool, { ...denver, ...target, time });
      const moon = await runToolContract(getSkyPositionTool, { ...denver, body: 'moon', time });
      const pos = SkyPositionOutput.parse(detail.structuredContent);
      const fraction = SkyPositionOutput.parse(moon.structuredContent).illuminated_fraction!;
      expect(event.transit_moon_illuminated_fraction).toBe(fraction);
      expectExactCarried(line, fraction);
      if ('body' in target) {
        expect(event.transit_magnitude).toBe(pos.magnitude);
        expect(event.transit_angular_diameter_arcsec).toBe(pos.angular_diameter_arcsec);
        expectExactCarried(line, pos.magnitude!);
        expectExactCarried(line, pos.angular_diameter_arcsec!);
      } else {
        expect(event).not.toHaveProperty('transit_magnitude');
        expect(event).not.toHaveProperty('transit_angular_diameter_arcsec');
      }
      if ('body' in target && target.body === 'moon') {
        expect(event).not.toHaveProperty('transit_moon_separation_degrees');
      } else {
        expect(event.transit_moon_separation_degrees).toBe(pos.moon_separation_degrees);
        expectExactCarried(line, pos.moon_separation_degrees!);
      }
    }
  });
  it('reports null measurements for a partial Mars cycle after culmination', async () => {
    const result = await runToolContract(getRiseSetTool, {
      ...denver,
      body: 'mars',
      start: '2027-02-20T08:00:00Z',
    });
    expect(RiseSetOutput.parse(result.structuredContent).events[0]).toMatchObject({
      transit_utc: null,
      transit_magnitude: null,
      transit_angular_diameter_arcsec: null,
      transit_moon_separation_degrees: null,
      transit_moon_illuminated_fraction: null,
    });
    expect(text(result)).toContain('unavailable');
  });
});
