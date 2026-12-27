/**
 * @fileoverview Horizons quantity 25, observer flags and local times on the wire.
 * @module tests/tools/horizons-rows.test
 */
import type { z } from '@cyanheads/mcp-ts-core';
import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import * as config from '@/config/server-config.js';
import { getEphemerisTool } from '@/mcp-server/tools/definitions/get-ephemeris.tool.js';
import { initEphemerisService } from '@/services/ephemeris/ephemeris-service.js';
import { initHorizonsService } from '@/services/horizons/horizons-service.js';

const site = { latitude: 51.48, longitude: 0 };
const apophis = { designation: '99942;', start: '2029-04-13T18:00', stop: '2029-04-13T22:00' };
const greenwich = [
  '2029-Apr-13 18:00,*,m,190.088401395,-18.848672732,110.885510853,-7.125222599,3.885,2.912,0.00064473800491,-6.2534310,165.0167,/T,170.1,0.1947,',
  '2029-Apr-13 19:00,C, ,183.636880956,-15.064954524,125.572667411,7.227957003,3.432,3.016,0.00049626004087,-6.0463951,161.1739,/T,165.4,0.1755,',
  '2029-Apr-13 20:00,N, ,172.280079550,-7.815482752,146.448305766,25.091018196,3.008,3.264,0.00035719865355,-5.3821705,150.5954,/T,153.3,0.1583,',
  '2029-Apr-13 21:00,A, ,149.814931470,7.362815017,190.082756561,45.365332070,2.890,3.743,0.00024926807120,-3.1575848,125.3981,/T,126.7,0.1439,',
  '2029-Apr-13 22:00, , ,108.204235847,27.984899263,268.955622099,37.628765664,4.222,4.606,0.00022905866261,1.6738865,82.2891,/T,82.3,0.1336,',
];

beforeAll(() => {
  initEphemerisService();
  initHorizonsService('https://example.test/horizons', 5000);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function reply(rows: string[]) {
  const send = vi.fn(async (_url: string) => new Response(['$$SOE', ...rows, '$$EOE'].join('\n')));
  vi.stubGlobal('fetch', send);
  return send;
}

async function read(input: z.input<typeof getEphemerisTool.input>) {
  const result = await runToolContract(getEphemerisTool, input);
  expect(result.isError).toBeFalsy();
  const data = getEphemerisTool.output
    .extend(getEphemerisTool.enrichment!)
    .parse(result.structuredContent);
  const text = result.content.map((part) => (part.type === 'text' ? part.text : '')).join('\n');
  return { ...data, text };
}

it('keeps the final single instant of a historical page when Horizons rounds a short window to its stop', async () => {
  const start = '1912-04-16T00:01:00.456Z';
  const site = { latitude: 47.6, longitude: -122.33 };
  const args = {
    ...site,
    designation: '499',
    start,
    stop: start,
    step: '6h',
    timezone: 'Europe/Dublin',
  };
  vi.stubGlobal('fetch', async (url: string) => {
    const stop = new URL(url).searchParams.get('STOP_TIME');
    const fraction = stop === "'1912-04-16T00:01:00.457Z'" ? '457' : '456';
    return new Response(
      `$$SOE\n1912-Apr-16 00:01:00.${fraction},*,m,97.703389494,25.046175124,147.577285864,64.705282894,1.274,4.620,1.69618739498381,16.0663770,70,/L,26,5,\n$$EOE`,
    );
  });
  const r = await read(args);
  expect(r.points).toMatchObject([
    { time_utc: start, time_local: '1912-04-15T23:36:00.456-00:25' },
  ]);
  expect(r.text).toContain('1912-04-15T23:36:00.456-00:25');
  expect(r.truncated).toBe(false);
  reply(['1912-Apr-16 00:01:00.458,*,m,97,25,147,64,1,4,1,16,70,/L,26,5,']);
  expect((await runToolContract(getEphemerisTool, args)).structuredContent).toMatchObject({
    error: { data: { reason: 'horizons_unavailable' } },
  });
});

it('keeps J2000 position, target brightness, distance and Sun side ahead of the lunar pair', async () => {
  reply(greenwich);
  const { points, text } = await read({ ...apophis, ...site });
  expect(points[0]).toMatchObject({
    ra_hours: 190.088401395 / 15,
    dec_degrees: -18.848672732,
    magnitude: 3.885,
    distance_au: 0.00064473800491,
    altitude_degrees: -7.125222599,
    sun_elongation_degrees: 165.0167,
    visibility: 'evening',
  });
  expect(points[0]).not.toHaveProperty('time_local');
  expect(text).toContain('elong 165.0° [165.0167] evening');
});

it('reads all five Greenwich sky flags alongside the Moon and local clock', async () => {
  reply(greenwich);
  const { points, text } = await read({ ...apophis, ...site, timezone: 'Europe/London' });
  expect(
    points.map((p) => [p.sky_condition, p.moon_above_horizon, p.moon_separation_degrees]),
  ).toEqual([
    ['daylight', true, 170.1],
    ['civil_twilight', false, 165.4],
    ['nautical_twilight', false, 153.3],
    ['astronomical_twilight', false, 126.7],
    ['dark', false, 82.3],
  ]);
  expect(points[2]).toMatchObject({
    time_local: '2029-04-13T21:00:00+01:00',
    moon_illuminated_fraction: 0.1583 / 100,
  });
  expect(text).toContain('daylight, Moon up');
  expect(text).toContain('nautical_twilight, Moon down');
  expect(text).toContain('Moon separation 153.3°');
  expect(text).toContain(`0.2% [fraction ${0.1583 / 100}]`);
  expect(text).toContain('2029-04-13T21:00:00+01:00');
});

it('keeps independent zero, unavailable and missing lunar values without site flags at Earth’s center', async () => {
  reply(
    ['0,98.6344,', 'n.a.,0,', '9.942,n.a.,', ''].map(
      (pair, i) => `2027-Feb-20 0${i}:00, , ,139,15,-12,3,0.0024,0,166.55,/T,${pair}`,
    ),
  );
  const { points, text } = await read({ designation: '301', start: '2027-02-20' });
  expect(points.map((p) => [p.moon_separation_degrees, p.moon_illuminated_fraction])).toEqual([
    [0, 98.6344 / 100],
    [null, 0],
    [9.942, null],
    [null, null],
  ]);
  for (const p of points) {
    expect(p).not.toHaveProperty('sky_condition');
    expect(p).not.toHaveProperty('moon_above_horizon');
  }
  expect(text).not.toMatch(/dark|Moon down/);
  expect(text).toContain('Moon separation 0.0°');
  expect(text).toContain('Moon separation n/a, illuminated 0.0% [fraction 0]');
  expect(text).toContain('Moon separation 9.9° [9.942], illuminated n/a');
});

it.each([
  ['00:20', 't', 0, true],
  ['07:50', 's', 0, false],
  ['16:50', 'r', 0, false],
  ['06:49', 'e', -1000, true],
  ['06:50', 'e', 0, false],
  ['06:50', 'e', 2000, true],
  ['07:50', 's', 39000000, true],
] as const)(
  'estimates the upper limb at %s under %s at %i m',
  async (clock, flag, elevation, up) => {
    reply([`2027-Feb-20 ${clock}, ,${flag},153,15,180,54,-1,4,0.67,0,175,/L,13.6,98.6791,`]);
    const { points, text } = await read({
      designation: '499',
      ...site,
      elevation,
      start: '2027-02-20',
      step: '10m',
    });
    expect(points[0]?.moon_above_horizon).toBe(up);
    expect(text).toContain(up ? 'Moon up' : 'Moon down');
  },
);

it('leaves unexpected flags unknown independently of the angular data', async () => {
  reply(['2027-Feb-20 00:20,?,x,153,15,n.a.,n.a.,-1,4,0.67,0,175,/L,13.6,98.6791,']);
  const { points, text } = await read({ designation: '499', ...site, start: '2027-02-20' });
  expect(points[0]).toMatchObject({
    sky_condition: null,
    moon_above_horizon: null,
    moon_separation_degrees: 13.6,
  });
  expect(text).toContain('sky n/a, Moon n/a');
});

it('applies the default to blank and omitted zones and honors an override for historical times', async () => {
  vi.spyOn(config, 'getServerConfig').mockReturnValue({
    ...config.getServerConfig(),
    defaultTimezone: 'Europe/London',
  });
  reply(['0100-Jan-01 00:00:00.500, , ,10,20,5,3,1.5,0,35,/L,22,45,']);
  for (const timezone of ['', undefined, 'UTC']) {
    const { points, text } = await read({
      designation: '301',
      start: '0100-01-01T00:00:00.500',
      timezone,
    });
    const local =
      timezone === 'UTC' ? '0100-01-01T00:00:00.500+00:00' : '0099-12-31T23:59:00.500-00:01';
    expect(points[0]?.time_local).toBe(local);
    expect(Date.parse(local)).toBe(Date.parse(points[0]!.time_utc));
    expect(text).toContain(local);
  }
});

it('changes offset across DST while keeping fractional zone-free start and both continuation times in UTC', async () => {
  const send = reply(
    ['00', '01', '02'].map((hh) => `2027-Mar-28 ${hh}:00:00.125, , ,10,20,5,3,1.5,0,35,/L,22,45,`),
  );
  const { points, text, notice } = await read({
    designation: '301',
    start: '2027-03-28T00:00:00.125',
    timezone: 'Europe/London',
    limit: 2,
  });
  expect(points.map((p) => p.time_local)).toEqual([
    '2027-03-28T00:00:00.125+00:00',
    '2027-03-28T02:00:00.125+01:00',
  ]);
  expect(text).toContain('2027-03-28T02:00:00.125+01:00');
  expect(notice).toContain(
    'start set to 2027-03-28T02:00:00.125Z and stop set to 2027-03-29T00:00:00.125Z',
  );
  expect(new URL(send.mock.calls[0]![0]).searchParams.get('START_TIME')).toBe(
    "'2027-03-28T00:00:00.125Z'",
  );
});

it('rejects an unknown zone before any HTTP call and gives the declared recovery', async () => {
  const send = reply([]);
  const result = await runToolContract(getEphemerisTool, { ...apophis, timezone: 'Mars/Olympus' });
  const hint = 'Pass a valid IANA timezone like America/Los_Angeles or UTC.';
  expect(result.structuredContent).toMatchObject({
    error: { data: { reason: 'invalid_timezone', recovery: { hint } } },
  });
  expect(JSON.stringify(result.content)).toContain(hint);
  expect(getEphemerisTool.errors).toContainEqual(
    expect.objectContaining({ reason: 'invalid_timezone', recovery: hint }),
  );
  expect(send).not.toHaveBeenCalled();
});
