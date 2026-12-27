/**
 * @fileoverview Horizons catalog inputs, selection tables and HTTP 200 refusals.
 * @module tests/tools/horizons-designations.test
 */
import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { getEphemerisTool } from '@/mcp-server/tools/definitions/get-ephemeris.tool.js';
import { initEphemerisService } from '@/services/ephemeris/ephemeris-service.js';
import { initHorizonsService } from '@/services/horizons/horizons-service.js';

const table = '$$SOE\n2027-Feb-20 00:00, , , 45, 12, 9, 5, 1.5, 0\n$$EOE';
const response = (target: string) => `Target body name: ${target}   {source: JPL}\n${table}`;

beforeAll(() => {
  initEphemerisService();
  initHorizonsService('https://example.test/horizons', 15000);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

async function request(designation: string, text: string) {
  const fetchSpy = vi.fn(async (_url: string) => new Response(text));
  vi.stubGlobal('fetch', fetchSpy);
  const result = await runToolContract(getEphemerisTool, { designation, start: '2027-02-20' });
  const url = fetchSpy.mock.calls[0]?.[0];
  const content = result.content.map((part) => (part.type === 'text' ? part.text : '')).join('\n');
  return {
    data: result.structuredContent,
    content,
    command: url && new URL(url).searchParams.get('COMMAND'),
  };
}

it('keeps bare names, true misses, valid tables and unknown refusals distinct', async () => {
  const bare = await request('Eros', response('Kerberos (904)'));
  expect(bare.data).toMatchObject({ designation: 'Eros', target_name: 'Kerberos (904)' });
  expect(bare.content).toContain('Kerberos (904)');
  const miss = await request('zzzzz;', ' Matching small-bodies: \n    No matches found.');
  expect(miss.data).toMatchObject({ error: { data: { reason: 'body_not_found' } } });
  expect((await request('1;', `Missing operator in "A".\n${table}`)).data).toMatchObject({
    shown: 1,
  });
  expect((await request('1;', 'Example: Missing operator in "A".')).data).toMatchObject({
    error: { data: { reason: 'horizons_unavailable' } },
  });
});

it.each([
  ['1P/Halley;CAP', 'Missing operator in "1P/HALLEY".', 'request_rejected', 'operator'],
  ['DES=;', 'Missing value for keyword "DES"', 'request_rejected', 'value'],
  [';', '*** Error: EPOCH not specified for user-input elements', 'request_rejected', 'EPOCH'],
  [
    '9999999;',
    'DXREAD: requested IOBJ=  9999999 is out of bounds, no action taken.',
    'body_not_found',
    'bounds',
  ],
  ['-999999', 'No such record, positive values only', 'body_not_found', 'positive'],
])('distinguishes the refusal for %s', async (input, line, reason, cause) => {
  const r = await request(
    input,
    `API SOURCE: NASA/JPL Horizons API\n\n${line}\r\nprivate response`,
  );
  expect(r.data).toMatchObject({
    error: {
      message: expect.stringContaining(cause),
      data: {
        reason,
        recovery: { hint: getEphemerisTool.errors?.find((e) => e.reason === reason)?.recovery },
      },
    },
  });
  expect(r.content).toContain(cause);
  expect(r.content).toContain('designation');
  expect(r.content).toContain(reason);
  expect(JSON.stringify(r)).not.toContain('private response');
});

it('selects the primary designation, not the match key, for a comet fragment', async () => {
  const r = await request(
    'DES=141P;CAP',
    ` Matching small-bodies:

    Record #  Epoch-yr  >MATCH DESIG<  Primary Desig  Name
    --------  --------  -------------  -------------  -------------------------
    90001070    2019    141P           141P            Machholz 2
    90001073    1999    1000152        141P-A          Machholz 2

 (2 matches. To SELECT, enter record # (integer), followed by semi-colon.)`,
  );
  expect(r.data).toMatchObject({
    error: {
      data: {
        reason: 'ambiguous_designation',
        match_count: 2,
        candidates: [
          { id: '90001070' },
          { id: '90001073', epoch_year: 1999, designation: '141P-A', name: 'Machholz 2' },
        ],
      },
    },
  });
  for (const fragment of ['90001073', '1999', '141P-A', 'Machholz 2', 'NOFRAG'])
    expect(r.content).toContain(fragment);
});

const names = ` Matching small-bodies:
    Record #  Epoch-yr  Primary Desig  >MATCH NAME<
    --------  --------  -------------  -------------------------
        2688            1982 HG1        Halley
    90000001    -239    1P              Halley`;
it('keeps signed years and absent epochs distinct', async () => {
  const r = await request('Halley', names);
  expect(r.data).toMatchObject({
    error: {
      data: {
        candidates: [
          { id: '2688', designation: '1982 HG1' },
          { id: '90000001', epoch_year: -239 },
        ],
      },
    },
  });
  expect(r.content).toContain('-239');
});
it('keeps asteroids and the newest epochs before applying the cap', async () => {
  const rows = Array.from(
    { length: 20 },
    (_, i) => `    ${90000002 + i}    2000    1P              Halley`,
  );
  const r = await request('Halley', [names, ...rows].join('\n'));
  expect(r.data).toMatchObject({
    error: { data: { reason: 'ambiguous_designation', match_count: 22 } },
  });
  expect(r.content).toContain('22');
  expect(r.content).toContain('20');
  expect(r.content).toContain('2688');
  expect(r.content).toContain('90000021');
  expect(r.content).not.toContain('90000001');
  expect(r.content).not.toContain('90000002');
});

it.each([
  ['433 Eros', '433;', '433 Eros (A898 PA)'],
  ['2867 Šteins', '2867;', '2867 Steins (1969 VC)'],
  ["6P/d'Arrest", 'DES=6P;CAP;NOFRAG', "6P/d'Arrest"],
  ['6P/d’Arrest', 'DES=6P;CAP;NOFRAG', "6P/d'Arrest"],
  ['1P', 'DES=1P;CAP;NOFRAG', '1P/Halley'],
  ['73P/Schwassmann-Wachmann 3-b', 'DES=73P-B;CAP;NOFRAG', '73P-B/Schwassmann-Wachmann 3'],
  ['73p/Schwassmann-Wachmann 3-bE', 'DES=73P-BE;CAP;NOFRAG', '73P-BE/Schwassmann-Wachmann 3'],
  ['3I/ATLAS', 'DES=3I;', 'ATLAS (C/2025 N1)'],
  ['C/2023 A3 (Tsuchinshan-ATLAS)', 'DES=C/2023 A3;CAP;NOFRAG', 'Tsuchinshan-ATLAS (C/2023 A3)'],
])('resolves %s and echoes both request and target', async (input, command, target) => {
  const r = await request(input, response(target));
  expect(r.command).toBe(`'${command}'`);
  expect(r.data).toMatchObject({ designation: input, target_name: target });
  expect(r.content).toContain(input);
  expect(r.content).toContain(target);
});

it('requires a named target for catalog names only', async () => {
  const r = await request('433 Eros', table);
  expect(r.data).toMatchObject({ error: { data: { reason: 'horizons_unavailable' } } });
  expect(r.content).toContain('verify');
  for (const input of ['433;', 'DES=1P;CAP', '1P']) {
    const unnamed = await request(input, table);
    expect(unnamed.data).toMatchObject({ designation: input, shown: 1 });
    expect(unnamed.data).not.toHaveProperty('target_name');
  }
});

it('rejects a mismatched name even when Horizons returns valid rows', async () => {
  const r = await request('2001 Mars Odyssey', response('2001 Einstein (1973 EB)'));
  expect(r.data).toMatchObject({ error: { data: { reason: 'body_not_found' } } });
  expect(r.content).toContain('2001 Einstein');
});
