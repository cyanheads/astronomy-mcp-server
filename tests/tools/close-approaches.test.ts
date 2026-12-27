/**
 * @fileoverview Close-approach searches, using the CAD 1.5 response layout.
 * @module tests/tools/close-approaches.test
 */
import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { findCloseApproachesTool } from '@/mcp-server/tools/definitions/find-close-approaches.tool.js';

const fields = [
  'des',
  'jd',
  'dist',
  'dist_min',
  'dist_max',
  'v_rel',
  't_sigma_f',
  'h',
  'diameter',
  'fullname',
];
const row = [
  '137108',
  '2461624.799043508',
  '0.0026060207695371',
  '0.00260524407264729',
  '0.00260679746682733',
  '26.2840539548859',
  '< 00:01',
  '18.05',
  null,
  '137108 (1999 AN10)',
];
const span = { start: '2027-08-01', stop: '2027-08-10' };
const signature = { version: '1.5' };
function serve(payload: unknown, status = 200) {
  const urls: URL[] = [];
  vi.stubGlobal('fetch', async (request: Request | URL | string) => {
    urls.push(new URL(request instanceof Request ? request.url : request));
    return Response.json(payload, { status });
  });
  return urls;
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('JPL Earth close approaches', () => {
  it.each([
    ['1972-01-01', '1972-01-01T00:00:42'],
    ['2000-01-01', '2000-01-01T00:01:04'],
    ['2016-12-31T23:59:59Z', '2017-01-01T00:01:07'],
    ['2017-01-01', '2017-01-01T00:01:09'],
  ])('converts both bounds with the offset in effect on %s', async (start, tdb) => {
    const urls = serve({ signature, count: 0, total: 0 });
    const result = await runToolContract(findCloseApproachesTool, { start, stop: start });
    expect(result.structuredContent).toMatchObject({ totalCount: 0 });
    expect(urls[0]?.searchParams.get('date-min')).toBe(tdb);
    expect(urls[0]?.searchParams.get('date-max')).toBe(tdb);
  });

  it('pages in UTC, parses columns by name, and rounds the JD after converting TDB', async () => {
    const urls = serve({ signature, count: 1, total: 9, fields, data: [row] });
    const result = await runToolContract(findCloseApproachesTool, {
      ...span,
      sort: 'distance',
      offset: 2,
      limit: 1,
    });
    expect(result.structuredContent).toMatchObject({
      totalCount: 9,
      next_offset: 3,
      offset: 2,
      limit: 1,
      approaches: [
        {
          designation: '137108',
          full_name: '137108 (1999 AN10)',
          ephemeris_designation: '137108;',
          time_utc: '2027-08-07T07:09:00Z',
          time_uncertainty: '< 00:01',
          distance_lunar: expect.closeTo(1.014, 3),
          distance_au: 0.0026060207695371,
          distance_min_au: 0.00260524407264729,
          distance_max_au: 0.00260679746682733,
          relative_velocity_km_s: 26.2840539548859,
          absolute_magnitude: 18.05,
          diameter_km: null,
        },
      ],
    });
    expect(urls).toHaveLength(1);
    expect(Object.fromEntries(urls[0]?.searchParams ?? [])).toMatchObject({
      'date-min': '2027-08-01T00:01:09',
      'date-max': '2027-08-10T00:01:09',
      'dist-max': '0.05',
      neo: 'false',
      sort: 'dist',
      limit: '1',
      'limit-from': '2',
      fullname: 'true',
      diameter: 'true',
    });
    const text = JSON.stringify(result.content);
    for (const value of [
      '137108;',
      '1999 AN10',
      '07:09:00Z',
      '00:01',
      '0.0026060207695371',
      '0.00260524407264729',
      '0.00260679746682733',
      '26.2840539548859',
      '18.05',
      'unknown',
      'offset 3',
    ])
      expect(text).toContain(value);
  });

  it.each([
    ['73P-B', '73P/Schwassmann-Wachmann 3-B', 'DES=73P-B;CAP;NOFRAG'],
    ['2024 OC2', 'P/2024 OC2 (PANSTARRS)', 'DES=2024 OC2;CAP;NOFRAG'],
    ['2017 U1', "'Oumuamua (A/2017 U1)", '2017 U1;'],
    ['2010 HA', '      (2010 HA)', '2010 HA;'],
    ['1P', '1P/Halley', 'DES=1P;CAP;NOFRAG'],
  ])('keeps the ephemeris selector for %s', async (des, name, command) => {
    const urls = serve({
      signature,
      count: 1,
      total: 1,
      fields,
      data: [[des, ...row.slice(1, 7), null, '0.082', name]],
    });
    const result = await runToolContract(findCloseApproachesTool, { ...span, sort: 'size' });
    expect(urls[0]?.searchParams.get('sort')).toBe('h');
    expect(result.structuredContent).toMatchObject({
      approaches: [
        {
          full_name: name.trim(),
          ephemeris_designation: command,
          absolute_magnitude: null,
          diameter_km: 0.082,
        },
      ],
    });
    expect(JSON.stringify(result.content)).toContain(command);
    expect(result.structuredContent).not.toHaveProperty('next_offset');
  });

  it.each([
    ['433 Eros', '433'],
    ['C/2004 MN4', 'C/2004 MN4'],
    ['DES=C/2023 A3;CAP;NOFRAG', 'C/2023 A3'],
    ['P/2024 OC2 (PANSTARRS)', 'P/2024 OC2'],
    ['p/2024 oc2', 'P/2024 OC2'],
    ['73P/Schwassmann-Wachmann 3-b', '73P-B'],
    ['73p/Schwassmann-Wachmann 3-bE', '73P-BE'],
    ['433;', '433'],
    ['DES=1P;CAP', '1P'],
    ['1P/Halley', '1P'],
    ['2004 MN4', '2004 MN4'],
  ])('applies default filters for %s even on empty pages', async (designation, id) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-01T00:00:00Z'));
    const urls = serve({ signature, count: 0, total: 0 });
    const out = await runToolContract(findCloseApproachesTool, { designation, limit: 1200 });
    expect(out.structuredContent).toMatchObject({
      start: '2027-01-01T00:00:00.000Z',
      stop: '2027-03-02T00:00:00.000Z',
      max_distance_au: 0.05,
      designation: id,
      approaches: [],
      totalCount: 0,
      notice: expect.stringContaining('1000'),
    });
    expect(JSON.stringify(out.content)).toContain('No close approaches');
    expect(urls[0]?.searchParams.has('neo')).toBe(false);
    expect(Object.fromEntries(urls[0]?.searchParams ?? [])).toMatchObject({
      des: id,
      limit: '1000',
      'dist-max': '0.05',
    });
  });

  it('distinguishes an exhausted page from no events', async () => {
    serve({ signature, count: 0, total: 7 });
    const r = await runToolContract(findCloseApproachesTool, { ...span, offset: 7 });
    expect(r.structuredContent).toMatchObject({ totalCount: 7, approaches: [] });
    expect(JSON.stringify(r.content)).toContain('past the last');
    expect(r.structuredContent).not.toHaveProperty('next_offset');
  });

  it.each([
    ['invalid designation', 'body_not_found'],
    ['specified object was not found', 'body_not_found'],
    ['invalid date-min', 'request_rejected'],
  ])('distinguishes JPL refusal %s', async (message, reason) => {
    const urls = serve({ code: '400', message, internal: 'should not leak' }, 400);
    const r = await runToolContract(findCloseApproachesTool, { designation: 'Apophis' });
    expect(r.structuredContent).toMatchObject({
      error: { data: { reason, recovery: { hint: expect.any(String) } } },
    });
    expect(JSON.stringify(r.content)).toContain(reason);
    expect(JSON.stringify(r)).not.toContain('should not leak');
    expect(urls).toHaveLength(1);
  });

  it.each([
    { signature, count: 1, total: 1 },
    { signature, count: 1, total: 1, fields, data: [['433']] },
    { signature, count: 1, total: 1, fields, data: [['433', '', ...row.slice(2)]] },
    { signature, count: 0, total: 1 },
    { signature: { version: '2.0' }, count: 0, total: 0 },
  ])('never reports an unusable reply as no matches', async (payload) => {
    serve(payload);
    expect((await runToolContract(findCloseApproachesTool, span)).structuredContent).toMatchObject({
      error: { data: { reason: 'cad_unavailable' } },
    });
  });

  it('checks the resolved name before claiming a result for a catalog name', async () => {
    serve({ signature, count: 1, total: 1, fields, data: [row] });
    const result = await runToolContract(findCloseApproachesTool, {
      ...span,
      designation: '137108 Eros',
    });
    expect(result.structuredContent).toMatchObject({
      error: { data: { reason: 'body_not_found' } },
    });
  });

  it.each([
    { start: '2027-02-29' },
    { stop: ' ' },
    { ...span, stop: '2027-01-01' },
    { offset: -1 },
    { limit: 0 },
    { max_distance_au: 0 },
    { designation: 'DES=;' },
  ])('rejects bad arguments before dispatch', async (input) => {
    const urls = serve({});
    expect((await runToolContract(findCloseApproachesTool, input)).isError).toBe(true);
    expect(urls).toHaveLength(0);
  });
});
