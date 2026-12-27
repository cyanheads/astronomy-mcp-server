/**
 * @fileoverview End-to-end tests for the five core tool handlers — schema conformance,
 *   format() parity at runtime, output shape, and the validation-gate error paths. The
 *   deep numeric correctness lives in the EphemerisService tests; here we verify the
 *   tool wiring, output shape, and the typed `ctx.fail` contracts.
 * @module tests/tools/core-tools.test
 */

import { createMockContext, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { findEventsTool } from '@/mcp-server/tools/definitions/find-events.tool.js';
import { getMoonPhaseTool } from '@/mcp-server/tools/definitions/get-moon-phase.tool.js';
import { getRiseSetTool } from '@/mcp-server/tools/definitions/get-rise-set.tool.js';
import { getSkyPositionTool } from '@/mcp-server/tools/definitions/get-sky-position.tool.js';
import { listVisibleTool } from '@/mcp-server/tools/definitions/list-visible.tool.js';
import { BODY_META } from '@/services/ephemeris/body-data.js';
import {
  getEphemerisService,
  initEphemerisService,
} from '@/services/ephemeris/ephemeris-service.js';
import { STAR_CATALOG } from '@/services/ephemeris/star-catalog.js';
import { captureRejected } from '../helpers/capture-thrown.js';
import { expectExactCarried, expectRoundedDisplay } from '../helpers/content-parity.js';

const SEATTLE = { latitude: 47.6062, longitude: -122.3321 };

beforeAll(() => {
  initEphemerisService();
});

describe('astronomy_get_sky_position', () => {
  it('returns a schema-conforming position for Mars', async () => {
    const ctx = createMockContext({ errors: getSkyPositionTool.errors });
    const input = getSkyPositionTool.input.parse({
      body: 'mars',
      ...SEATTLE,
      time: '2024-08-01T08:00:00Z',
    });
    const result = await getSkyPositionTool.handler(input, ctx);
    expect(result).toEqual(expect.schemaMatching(getSkyPositionTool.output));
    expect(result.body).toBe('mars');
  });

  /**
   * The body card at `astronomy://body/{body}` carries classification, size, and
   * naked-eye visibility, but a client with no resource support could not reach any of
   * it — and the README already described the tool as carrying it. These pin the tool's
   * copy against the resource itself, so the two cannot drift apart.
   */
  it('carries the body card metadata a resource-less client cannot otherwise reach', async () => {
    const ctx = createMockContext({ errors: getSkyPositionTool.errors });
    const input = getSkyPositionTool.input.parse({
      body: 'jupiter',
      ...SEATTLE,
      time: '2024-08-01T08:00:00Z',
    });
    const result = await getSkyPositionTool.handler(input, ctx);
    expect(result.body_metadata).toEqual({
      type: 'planet',
      mean_radius_km: 69911,
      naked_eye: true,
    });
  });

  it('agrees with the body resource on every field it copies', async () => {
    // The tool must not become a second, drifting source for these values.
    const ctx = createMockContext({ errors: getSkyPositionTool.errors });
    for (const body of ['sun', 'moon', 'uranus', 'pluto'] as const) {
      const input = getSkyPositionTool.input.parse({ body, ...SEATTLE });
      const result = await getSkyPositionTool.handler(input, ctx);
      const card = BODY_META[body];
      expect(result.body_metadata, `${body} metadata`).toEqual({
        type: card.type,
        mean_radius_km: card.meanRadiusKm,
        naked_eye: card.nakedEye,
      });
    }
  });

  it('omits the metadata for a star, which has no body card', async () => {
    // BODY_META covers the ten solar-system bodies only; a catalog star has no card, and
    // an absent field is the honest answer rather than a fabricated one.
    const ctx = createMockContext({ errors: getSkyPositionTool.errors });
    const input = getSkyPositionTool.input.parse({ star: 'Vega', ...SEATTLE });
    const result = await getSkyPositionTool.handler(input, ctx);
    expect(result.body).toBe('Vega');
    expect(result.body_metadata).toBeUndefined();
  });

  it('carries the metadata on content[] as well as structuredContent', async () => {
    const ctx = createMockContext({ errors: getSkyPositionTool.errors });
    const input = getSkyPositionTool.input.parse({ body: 'uranus', ...SEATTLE });
    const result = await getSkyPositionTool.handler(input, ctx);
    const [block] = getSkyPositionTool.format!(result);
    const text = block && block.type === 'text' ? block.text : '';
    expect(text).toContain('planet');
    expect(text).toContain('25362');
    // Uranus is the naked-eye:false case — the flag has to read as false, not be omitted.
    expect(text).toMatch(/naked[- ]eye/i);
    expect(text.toLowerCase()).toContain('no');
  });

  it('resolves a named star and ignores body when star is set', async () => {
    const ctx = createMockContext({ errors: getSkyPositionTool.errors });
    const input = getSkyPositionTool.input.parse({ star: 'Vega', body: 'mars', ...SEATTLE });
    const result = await getSkyPositionTool.handler(input, ctx);
    expect(result.body).toBe('Vega');
  });

  it('fails with body_required when neither body nor star is supplied', () => {
    const ctx = createMockContext({ errors: getSkyPositionTool.errors });
    const input = getSkyPositionTool.input.parse({ ...SEATTLE });
    expect(() => getSkyPositionTool.handler(input, ctx)).toThrow(/body|star/i);
  });

  it('format() renders every output field at runtime', async () => {
    const ctx = createMockContext({ errors: getSkyPositionTool.errors });
    const input = getSkyPositionTool.input.parse({ body: 'jupiter', ...SEATTLE });
    const result = await getSkyPositionTool.handler(input, ctx);
    const block = getSkyPositionTool.format!(result)[0];
    const text = block && block.type === 'text' ? block.text : '';
    expect(text).toContain('jupiter');
    expect(text).toContain('Magnitude');
    expect(text).toContain('Constellation');
  });

  it('format() keeps a rounded report while carrying every exact coordinate', async () => {
    const ctx = createMockContext({ errors: getSkyPositionTool.errors });
    const input = getSkyPositionTool.input.parse({
      body: 'mars',
      ...SEATTLE,
      time: '2024-08-01T08:00:00Z',
    });
    const result = await getSkyPositionTool.handler(input, ctx);
    const block = getSkyPositionTool.format!(result)[0];
    const text = block && block.type === 'text' ? block.text : '';
    // The report a human reads stays rounded at each field's chosen precision…
    expectRoundedDisplay(text);
    expect(text).toContain(`RA ${result.equatorial.ra_hours.toFixed(4)} h`);
    expect(text).toContain(`altitude ${result.horizontal.altitude_degrees.toFixed(2)}°`);
    // …and a content[]-only client can still recover what structuredContent says.
    expectExactCarried(text, result.equatorial.ra_hours);
    expectExactCarried(text, result.equatorial.dec_degrees);
    expect(result.equatorial.distance_au).toBeTypeOf('number');
    expectExactCarried(text, result.equatorial.distance_au!);
    expectExactCarried(text, result.horizontal.altitude_degrees);
    expectExactCarried(text, result.horizontal.azimuth_degrees);
    expectExactCarried(text, result.ecliptic.longitude_degrees);
    expectExactCarried(text, result.ecliptic.latitude_degrees);
    if (result.magnitude !== null) expectExactCarried(text, result.magnitude);
    if (result.angular_diameter_arcsec !== null) {
      expectExactCarried(text, result.angular_diameter_arcsec);
    }
    if (result.phase_angle_degrees !== null) expectExactCarried(text, result.phase_angle_degrees);
    if (result.illuminated_fraction !== null) {
      expect(text).toContain(`[fraction ${result.illuminated_fraction}]`);
    }
    expect(text).toContain(`**Sun elongation:** ${result.sun_elongation_degrees.toFixed(1)}°`);
    expectExactCarried(text, result.sun_elongation_degrees);
  });

  it('reports the angular distance from the Sun', async () => {
    const ctx = createMockContext({ errors: getSkyPositionTool.errors });
    const at = async (raw: Record<string, unknown>) =>
      getSkyPositionTool.handler(
        getSkyPositionTool.input.parse({ ...SEATTLE, time: '2026-09-23T20:00:00Z', ...raw }),
        ctx,
      );
    expect((await at({ body: 'mercury' })).sun_elongation_degrees).toBeCloseTo(19.9, 1);
    expect((await at({ body: 'sun' })).sun_elongation_degrees).toBe(0);
    const star = await at({ star: 'Polaris' });
    expect(star.sun_elongation_degrees).toBeGreaterThan(0);
    expect(star).toEqual(expect.schemaMatching(getSkyPositionTool.output));
  });

  it('resolves an abbreviated Bayer designation to the catalog star', async () => {
    const ctx = createMockContext({ errors: getSkyPositionTool.errors });
    for (const star of ['Alpha CMa', 'α CMa', 'α Canis Majoris']) {
      const result = await getSkyPositionTool.handler(
        getSkyPositionTool.input.parse({ star, ...SEATTLE }),
        ctx,
      );
      expect(result.body, star).toBe('Sirius');
    }
  });

  it('states the star catalog_s size and scope on the `star` input', () => {
    const description = getSkyPositionTool.input.shape.star.description ?? '';
    expect(description).toContain(`${STAR_CATALOG.length}`);
    expect(description).toMatch(/Polaris/);
    expect(description).toMatch(/not an arbitrary star/i);
  });
});

describe('astronomy_get_moon_phase', () => {
  it('keeps the measured phase and the exact quarter schedule separate from the label', async () => {
    const result = await runToolContract(getMoonPhaseTool, {
      time: '2026-11-30T12:00:00Z',
      timezone: 'America/Los_Angeles',
    });
    const phase = getMoonPhaseTool.output.parse(result.structuredContent);
    expect(phase.time_local).toBe('2026-11-30T04:00:00-08:00');
    expect(phase.phase_longitude_degrees).toBeCloseTo(260.44138, 5);
    expect(phase.illuminated_fraction).toBeCloseTo(0.584258, 6);
    expect(phase.age_days).toBeCloseTo(21.20645, 5);
    expect(phase.next_quarters.map((q) => [q.quarter, q.time_utc, q.time_local])).toEqual([
      ['last_quarter', '2026-12-01T06:09:14.538Z', '2026-11-30T22:09:14-08:00'],
      ['new', '2026-12-09T00:52:31.284Z', '2026-12-08T16:52:31-08:00'],
      ['first_quarter', '2026-12-17T05:43:14.883Z', '2026-12-16T21:43:14-08:00'],
      ['full', '2026-12-24T01:28:45.040Z', '2026-12-23T17:28:45-08:00'],
    ]);
    expect(phase.phase_name).toBe('Waning Gibbous');
    expect(result.content[0]).toMatchObject({
      type: 'text',
      text: expect.stringMatching(/^## Moon — Waning Gibbous\n/),
    });
  });

  it('returns a schema-conforming phase record', async () => {
    const ctx = createMockContext({ errors: getMoonPhaseTool.errors });
    const input = getMoonPhaseTool.input.parse({ time: '2024-04-23T23:49:00Z' });
    const result = await getMoonPhaseTool.handler(input, ctx);
    expect(result).toEqual(expect.schemaMatching(getMoonPhaseTool.output));
    expect(result.next_quarters).toHaveLength(4);
  });

  /**
   * `phase_angle_degrees` meant opposite things on two tools: the Sun–body–observer angle
   * (0 = full) on sky_position / list_visible, and the Moon–Sun longitude difference
   * (180 = full) here. The moon-phase field is renamed so each name has one meaning.
   */
  it('reports phase_longitude_degrees on both surfaces, distinct from sky_position_s phase angle', async () => {
    const time = '2026-09-26T16:49:32Z';
    const result = await getMoonPhaseTool.handler(
      getMoonPhaseTool.input.parse({ time }),
      createMockContext({ errors: getMoonPhaseTool.errors }),
    );
    expect(result.phase_longitude_degrees).toBeCloseTo(180, 3);
    expect(result.phase_name).toBe('Full Moon');
    expect(result).not.toHaveProperty('phase_angle_degrees');
    expect(Object.keys(getMoonPhaseTool.output.shape)).not.toContain('phase_angle_degrees');

    const block = getMoonPhaseTool.format!(result)[0];
    const text = block && block.type === 'text' ? block.text : '';
    expect(text).toContain(`**Phase longitude:** ${result.phase_longitude_degrees.toFixed(1)}°`);
    expectExactCarried(text, result.phase_longitude_degrees);
    expect(text).not.toMatch(/phase angle/i);

    // The same instant on sky_position: its phase angle is near 0 at full moon.
    const moon = await getSkyPositionTool.handler(
      getSkyPositionTool.input.parse({ body: 'moon', latitude: 0, longitude: 0, time }),
      createMockContext({ errors: getSkyPositionTool.errors }),
    );
    expect(moon.phase_angle_degrees!).toBeLessThan(5);
  });
});

describe('astronomy_get_rise_set', () => {
  it('renders a certified shallow Moon rise on both surfaces', async () => {
    const result = await runToolContract(getRiseSetTool, {
      body: 'moon',
      latitude: 68,
      longitude: 18.96,
      start: '2026-09-07T12:00:00Z',
      count: 3,
    });
    expect(result.isError).toBeFalsy();
    const out = getRiseSetTool.output.parse(result.structuredContent);
    expect(out.events[1]?.rise_utc?.slice(0, 19)).toBe('2026-09-07T20:09:30');
    expect(
      result.content.some(
        (block) => block.type === 'text' && block.text.includes(out.events[1]!.rise_utc!),
      ),
    ).toBe(true);
  });

  it('renders preceding polar twilight and local times before the first cycle', async () => {
    const result = await runToolContract(getRiseSetTool, {
      body: 'sun',
      latitude: -67.39,
      longitude: -68.13,
      start: '2027-06-22T06:34:32.666Z',
      count: 3,
      timezone: 'America/Punta_Arenas',
    });
    const out = getRiseSetTool.output.parse(result.structuredContent);
    expect(out.events).toHaveLength(3);
    expect(out.night_in_progress?.civil).toEqual({
      dusk_utc: '2027-06-21T19:21:49.002Z',
      dawn_utc: '2027-06-22T13:47:00.278Z',
      dusk_local: '2027-06-21T16:21:49-03:00',
      dawn_local: '2027-06-22T10:47:00-03:00',
    });
    const text = result.content
      .flatMap((block) => (block.type === 'text' ? [block.text] : []))
      .join('\n');
    const nightText = text.slice(text.indexOf('Night in progress'), text.indexOf('1. Rise'));
    for (const pair of Object.values(out.night_in_progress!))
      for (const stamp of Object.values(pair)) expect(nightText).toContain(stamp!);
  });

  it('returns rise/set with twilight for the sun and conforms to schema', async () => {
    const ctx = createMockContext({ errors: getRiseSetTool.errors });
    const input = getRiseSetTool.input.parse({
      body: 'sun',
      ...SEATTLE,
      start: '2024-06-21T00:00:00Z',
    });
    const result = await getRiseSetTool.handler(input, ctx);
    expect(result).toEqual(expect.schemaMatching(getRiseSetTool.output));
    expect(result.events[0]?.twilight).toBeDefined();
  });

  it('omits twilight for a non-sun body', async () => {
    const ctx = createMockContext({ errors: getRiseSetTool.errors });
    const input = getRiseSetTool.input.parse({
      body: 'moon',
      ...SEATTLE,
      start: '2024-06-21T00:00:00Z',
    });
    const result = await getRiseSetTool.handler(input, ctx);
    expect(result.events[0]?.twilight).toBeUndefined();
  });

  /** Every `content[]` text block joined — `format()` output plus the enrichment trailer. */
  const textOf = (result: Awaited<ReturnType<typeof runToolContract>>) =>
    result.content.map((b) => (b.type === 'text' ? b.text : '')).join('\n');

  const RAINIER = {
    body: 'sun',
    latitude: 46.8523,
    longitude: -121.7603,
    elevation: 4392,
    start: '2026-11-21T20:00:00Z',
    count: 2,
    timezone: 'America/Los_Angeles',
  } as const;

  it('pins the level-horizon Rainier default on both surfaces', async () => {
    const result = await runToolContract(getRiseSetTool, RAINIER);
    const out = getRiseSetTool.output.parse(result.structuredContent);
    expect(out.events[0]).toMatchObject({
      rise_utc: null,
      set_utc: '2026-11-22T00:25:26.148Z',
      set_local: '2026-11-21T16:25:26-08:00',
    });
    expect(out.events[1]?.rise_utc).toBe('2026-11-22T15:21:29.299Z');
    expect(textOf(result)).toContain('2026-11-21T16:25:26-08:00');
  });

  it('includes horizon dip in the Rainier crossings on both client surfaces', async () => {
    const result = await runToolContract(getRiseSetTool, {
      ...RAINIER,
      height_above_horizon: 3000,
    });
    expect(result.isError).toBeFalsy();
    const out = getRiseSetTool.output.parse(result.structuredContent);
    expect(out.events[0]).toMatchObject({
      rise_utc: null,
      set_utc: '2026-11-22T00:38:55.232Z',
      set_local: '2026-11-21T16:38:55-08:00',
    });
    const nextRise = out.events[1]?.rise_utc ?? '';
    expect(Math.abs(Date.parse(nextRise) - Date.parse('2026-11-22T15:07:57.357Z'))).toBeLessThan(
      100,
    );
    const text = textOf(result);
    expect(text).toContain('2026-11-22T00:38:55.232Z');
    expect(text).toContain('2026-11-21T16:38:55-08:00');
    expect(text).toContain(nextRise);
    const zero = await runToolContract(getRiseSetTool, { ...RAINIER, height_above_horizon: 0 });
    const omitted = await runToolContract(getRiseSetTool, RAINIER);
    expect(zero).toEqual(omitted);
  });

  it('returns the night in progress after sunset on both surfaces', async () => {
    // 19:00 local in Seattle, after the 18:22 sunset.
    const start = '2026-10-15T02:00:00Z';
    const timezone = 'America/Los_Angeles';
    const result = await runToolContract(getRiseSetTool, {
      body: 'sun',
      ...SEATTLE,
      start,
      timezone,
    });
    expect(result.isError).toBeFalsy();
    const out = getRiseSetTool.output.parse(result.structuredContent);
    const { nightInProgress } = getEphemerisService().riseSetSearch(
      { kind: 'body', body: 'sun' },
      { ...SEATTLE, elevation: 0 },
      new Date(start),
      1,
      timezone,
    );
    const depths = ['civil', 'nautical', 'astronomical'] as const;
    for (const depth of depths) {
      const p = nightInProgress![depth];
      expect(out.night_in_progress?.[depth], depth).toEqual({
        dawn_utc: p.dawnUtc,
        dusk_utc: p.duskUtc,
        dawn_local: p.dawnLocal,
        dusk_local: p.duskLocal,
      });
    }
    // The night is not a cycle: events and the count are what was asked for.
    expect(out.events).toHaveLength(1);
    expect((result.structuredContent as { totalCount?: number }).totalCount).toBe(1);

    // content[]: the night renders before the first cycle, carrying every time.
    const text = textOf(result);
    const heading = text.indexOf(
      'Night in progress (under way at the search start; times before the start have already passed):',
    );
    const firstCycle = text.indexOf('1. Rise');
    expect(heading).toBeGreaterThan(-1);
    expect(heading).toBeLessThan(firstCycle);
    const block = text.slice(heading, firstCycle);
    for (const depth of depths) {
      for (const value of Object.values(out.night_in_progress![depth])) {
        expect(block).toContain(value as string);
      }
    }
  });

  it('carries no night in progress while the Sun is up', async () => {
    const day = await runToolContract(getRiseSetTool, {
      body: 'sun',
      ...SEATTLE,
      start: '2026-08-11T20:00:00Z',
    });
    expect('night_in_progress' in (day.structuredContent as object)).toBe(false);
    expect(textOf(day)).not.toContain('Night in progress');
  });

  const TROMSO = { latitude: 69.65, longitude: 18.96 };

  it('gives each polar-night cycle its own night on both surfaces', async () => {
    const result = await runToolContract(getRiseSetTool, {
      body: 'sun',
      ...TROMSO,
      start: '2026-11-26T23:00:00Z',
      count: 2,
    });
    expect(result.isError).toBeFalsy();
    const text = textOf(result);
    const second = text.slice(text.indexOf('2. Rise'));
    expect(second).toContain('Never rises above the horizon at this latitude/date.');
    expect(second).toContain(
      'Civil twilight: dawn 2026-11-29T07:42:51.928Z, dusk 2026-11-28T13:23:55.715Z',
    );
    expect(second).not.toContain('2026-11-27T13:26:39');
  });

  it('opens a polar-night afternoon with the rest of that day on both surfaces', async () => {
    const result = await runToolContract(getRiseSetTool, {
      body: 'sun',
      ...TROMSO,
      start: '2026-12-10T12:00:00Z',
      count: 2,
      timezone: 'Europe/Oslo',
    });
    const out = getRiseSetTool.output.parse(result.structuredContent);
    const rest = out.events[0]!;
    expect(rest).toMatchObject({
      rise_utc: null,
      set_utc: null,
      transit_utc: null,
      transit_altitude_degrees: null,
    });
    expect(rest.twilight?.civil).toEqual({
      dusk_utc: '2026-12-10T12:58:42.578Z',
      dawn_utc: '2026-12-11T08:16:59.773Z',
      dusk_local: '2026-12-10T13:58:42+01:00',
      dawn_local: '2026-12-11T09:16:59+01:00',
    });
    expect(out.night_in_progress).toBeUndefined();
    expect(out.events[1]?.transit_utc?.slice(0, 10)).toBe('2026-12-11');
    expect(textOf(result)).toContain(
      `1. Rise none · Set none · Transit none\n   ${rest.note}\n   Civil twilight: dawn 2026-12-11T08:16:59.773Z, dusk 2026-12-10T12:58:42.578Z`,
    );
  });

  it('carries no earlier night as in progress on a short polar night, on both surfaces', async () => {
    // 67.4° N: 2026-12-21 has no sunrise, and the last sunset, on the 20th, began a night
    // that ended that morning. The first cycle is the rest of the 21st and holds its night.
    const result = await runToolContract(getRiseSetTool, {
      body: 'sun',
      latitude: 67.4,
      longitude: 18.96,
      start: '2026-12-21T15:42:11.858Z',
      count: 4,
    });
    const out = getRiseSetTool.output.parse(result.structuredContent);
    expect('night_in_progress' in (result.structuredContent as object)).toBe(false);
    expect(out.events[0]?.twilight?.civil.dusk_utc).toBe('2026-12-21T13:29:35.001Z');
    const text = textOf(result);
    expect(text).not.toContain('Night in progress');
    expect(text).not.toContain('2026-12-20T13:29');
  });
});

describe('astronomy_find_events', () => {
  it('answers a solar eclipse without coordinates with global circumstances', async () => {
    const ctx = createMockContext({ errors: findEventsTool.errors });
    const input = findEventsTool.input.parse({
      event: 'solar_eclipse',
      start: '2024-01-01T00:00:00Z',
    });
    const result = await findEventsTool.handler(input, ctx);
    expect(result).toEqual(expect.schemaMatching(findEventsTool.output));
    expect(result.events[0]?.time_utc.startsWith('2024-04-08')).toBe(true);
    expect(result.events[0]?.peak_latitude_degrees).toBeTypeOf('number');
  });

  it('fails body_required for an opposition without a body', async () => {
    const ctx = createMockContext({ errors: findEventsTool.errors });
    const input = findEventsTool.input.parse({
      event: 'opposition',
      start: '2024-01-01T00:00:00Z',
    });
    await expect(Promise.resolve().then(() => findEventsTool.handler(input, ctx))).rejects.toThrow(
      /body/i,
    );
  });

  it('fails body_not_supported for max_elongation of an outer planet', async () => {
    const ctx = createMockContext({ errors: findEventsTool.errors });
    const input = findEventsTool.input.parse({
      event: 'max_elongation',
      body: 'jupiter',
      start: '2024-01-01T00:00:00Z',
    });
    const err = await captureRejected(() => findEventsTool.handler(input, ctx));
    expect(err?.data?.reason).toBe('body_not_supported');
    // The alternatives ride the recovery hint, which is what reaches the agent.
    expect(err?.data?.recovery?.hint).toMatch(/mercury|venus/i);
  });

  it('returns geocentric equinoxes without an observer and conforms to schema', async () => {
    const ctx = createMockContext({ errors: findEventsTool.errors });
    const input = findEventsTool.input.parse({
      event: 'equinox',
      start: '2024-01-01T00:00:00Z',
      count: 2,
    });
    const result = await findEventsTool.handler(input, ctx);
    expect(result).toEqual(expect.schemaMatching(findEventsTool.output));
    expect(result.events).toHaveLength(2);
  });
});

describe('astronomy_list_visible', () => {
  it('ranks above-horizon bodies first and flags others on both client surfaces', async () => {
    const result = await runToolContract(listVisibleTool, {
      ...SEATTLE,
      time: '2026-11-22T06:00:00Z',
      min_altitude: -15,
    });
    const out = listVisibleTool.output.parse(result.structuredContent);
    expect(out.bodies.map((b) => [b.body, b.rank, b.horizontal.above_horizon])).toEqual([
      ['moon', 1, true],
      ['saturn', 2, true],
      ['jupiter', 3, false],
      ['mars', 4, false],
    ]);
    const block = result.content[0];
    const text = block?.type === 'text' ? block.text : '';
    expect(text).toContain('4 bodies returned');
    for (const b of out.bodies) {
      expect(text).toContain(`## ${b.rank}. ${b.body} — ${b.visibility_note}`);
      if (!b.horizontal.above_horizon)
        expect(b.visibility_note).toMatch(/ — below the horizon, not visible$/);
    }
  });
  it('includes Venus at exactly zero altitude and labels it at the horizon', async () => {
    const service = getEphemerisService();
    const position = service.position.bind(service);
    const spy = vi.spyOn(service, 'position').mockImplementation((...args) => {
      const result = position(...args);
      if (result.body === 'venus') {
        result.horizontal.altitudeDegrees = 0;
        result.horizontal.aboveHorizon = false;
      }
      return result;
    });
    try {
      const result = await runToolContract(listVisibleTool, {
        ...SEATTLE,
        time: '2026-11-22T06:00:00Z',
        min_altitude: 0,
      });
      const out = listVisibleTool.output.parse(result.structuredContent);
      const venus = out.bodies.at(-1);
      expect(venus).toMatchObject({
        body: 'venus',
        horizontal: { altitude_degrees: 0, above_horizon: false },
      });
      const horizonNote = 'at the N horizon — at the horizon, not visible';
      expect.soft(venus?.visibility_note).toContain(horizonNote);
      const block = result.content[0];
      const text = block?.type === 'text' ? block.text : '';
      const lines = text.split('\n');
      const headlineIndex = lines.findIndex((line) =>
        line.startsWith(`## ${venus?.rank}. venus —`),
      );
      expect.soft(lines[headlineIndex]).toContain(horizonNote);
      expect(lines[headlineIndex + 1]).toContain('(at horizon)');
    } finally {
      spy.mockRestore();
    }
  });

  it('returns a ranked list with the sky-condition gate fields in the output', async () => {
    const ctx = createMockContext({ errors: listVisibleTool.errors });
    const input = listVisibleTool.input.parse({ ...SEATTLE, time: '2024-06-21T20:00:00Z' });
    const result = await listVisibleTool.handler(input, ctx);
    expect(result).toEqual(expect.schemaMatching(listVisibleTool.output));
    expect(result.bodies[0]?.rank).toBe(1);
    // Sky condition, sun altitude, and count ride the output (not enrichment) so
    // content[]-only clients receive them.
    expect(result.sky_condition).toBe('daylight');
    expect(result.total_count).toBe(result.bodies.length);
  });

  it('carries each body_s Sun elongation on both surfaces and daylight-aware notes', async () => {
    // 13:00 local in Seattle with the Sun at ~42°: Mercury (~20° from the Sun) and Mars
    // used to read "bright" and "easily visible".
    const result = await listVisibleTool.handler(
      listVisibleTool.input.parse({ ...SEATTLE, time: '2026-09-23T20:00:00Z' }),
      createMockContext({ errors: listVisibleTool.errors }),
    );
    expect(result).toEqual(expect.schemaMatching(listVisibleTool.output));
    expect(result.sky_condition).toBe('daylight');
    const block = listVisibleTool.format!(result)[0];
    const text = block && block.type === 'text' ? block.text : '';
    for (const b of result.bodies) {
      expect(b.sun_elongation_degrees, b.body).toBeTypeOf('number');
      expect(text).toContain(`elong ${b.sun_elongation_degrees.toFixed(1)}°`);
      expectExactCarried(text, b.sun_elongation_degrees);
    }
    for (const body of ['mercury', 'mars']) {
      const hit = result.bodies.find((b) => b.body === body)!;
      expect(hit.visibility_note).toContain('daylight, not naked-eye visible');
      expect(text).toContain(`${hit.rank}. ${body} — ${hit.visibility_note}`);
    }
    expect(result.bodies.find((b) => b.body === 'mercury')!.sun_elongation_degrees).toBeCloseTo(
      19.9,
      1,
    );
  });
});

/**
 * Strict inputs are a client-visible contract change, not an internal detail: a
 * caller who misspells an argument now gets that key named back instead of a
 * plausible answer computed without it. `tool()` applies `.strict()` to `input`,
 * so the schema these tests parse through is the same one the dispatcher runs.
 */
describe('strict tool inputs', () => {
  const MINIMAL = [
    [getSkyPositionTool, { body: 'mars', ...SEATTLE }],
    [getRiseSetTool, { body: 'sun', ...SEATTLE }],
    [getMoonPhaseTool, {}],
    [findEventsTool, { event: 'equinox' }],
    [listVisibleTool, SEATTLE],
  ] as const;

  it.each(MINIMAL.map(([t, i]) => [t.name, t, i] as const))(
    '%s rejects an unrecognized top-level argument by name',
    (_name, tool, minimal) => {
      const result = tool.input.safeParse({ ...minimal, timezon: 'America/Los_Angeles' });
      expect(result.success).toBe(false);
      const issue = result.error?.issues[0];
      expect(issue?.code).toBe('unrecognized_keys');
      // The name is the whole point — a bare "invalid input" would leave the
      // caller guessing which of their arguments the server threw away.
      expect(issue?.message).toContain('timezon');
    },
  );

  it.each(MINIMAL.map(([t, i]) => [t.name, t, i] as const))(
    '%s still accepts its declared arguments',
    (_name, tool, minimal) => {
      expect(tool.input.safeParse(minimal).success).toBe(true);
    },
  );
});
