/**
 * @fileoverview Cross-cutting assertions over every declared `errors[]` entry on the
 *   server's definition surface. Two contracts live here. First, every declared reason
 *   resolves one of two ways — a literal `ctx.fail('<reason>'` in the handler, or a
 *   `thrownBy: 'service'` marker saying the service layer produces it — so no entry
 *   advertises a failure mode nothing can raise. The `error-contract-unthrown` lint rule
 *   checks the same thing but fires only on a handler already holding one literal
 *   `ctx.fail`, which leaves the fully service-thrown definitions unchecked; this closes
 *   that gap. Second, a declared `recovery` reaches both client surfaces — the
 *   `structuredContent.error` envelope and the `content[]` text — for a handler-thrown
 *   reason as well as a service-thrown one, since clients split on which they forward.
 * @module tests/tools/error-contract-coverage.test
 */

import type { ErrorContract } from '@cyanheads/mcp-ts-core/errors';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { bodyResource } from '@/mcp-server/resources/definitions/body.resource.js';
import { findCloseApproachesTool } from '@/mcp-server/tools/definitions/find-close-approaches.tool.js';
import { findEventsTool } from '@/mcp-server/tools/definitions/find-events.tool.js';
import { getEphemerisTool } from '@/mcp-server/tools/definitions/get-ephemeris.tool.js';
import { getMoonPhaseTool } from '@/mcp-server/tools/definitions/get-moon-phase.tool.js';
import { getRiseSetTool } from '@/mcp-server/tools/definitions/get-rise-set.tool.js';
import { getSatellitePassesTool } from '@/mcp-server/tools/definitions/get-satellite-passes.tool.js';
import { getSkyPositionTool } from '@/mcp-server/tools/definitions/get-sky-position.tool.js';
import { listVisibleTool } from '@/mcp-server/tools/definitions/list-visible.tool.js';
import {
  getEphemerisService,
  initEphemerisService,
} from '@/services/ephemeris/ephemeris-service.js';
import { initHorizonsService } from '@/services/horizons/horizons-service.js';
import { initSatelliteService } from '@/services/satellite/satellite-service.js';
import { captureThrown } from '../helpers/capture-thrown.js';

const SEATTLE = { latitude: 47.6062, longitude: -122.3321 };

beforeAll(() => {
  initEphemerisService();
  initHorizonsService('https://example.test/horizons', 5000);
  initSatelliteService('https://example.test/celestrak', 5000, 7_200_000);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** One definition's declared contract plus the handler source the reasons are checked against. */
interface ContractCase {
  errors: readonly ErrorContract[] | undefined;
  handler: unknown;
  name: string;
}

const CONTRACT_CASES: ContractCase[] = [
  {
    name: 'astronomy_find_close_approaches',
    errors: findCloseApproachesTool.errors,
    handler: findCloseApproachesTool.handler,
  },
  {
    name: 'astronomy_get_sky_position',
    errors: getSkyPositionTool.errors,
    handler: getSkyPositionTool.handler,
  },
  {
    name: 'astronomy_get_rise_set',
    errors: getRiseSetTool.errors,
    handler: getRiseSetTool.handler,
  },
  {
    name: 'astronomy_get_moon_phase',
    errors: getMoonPhaseTool.errors,
    handler: getMoonPhaseTool.handler,
  },
  { name: 'astronomy_find_events', errors: findEventsTool.errors, handler: findEventsTool.handler },
  {
    name: 'astronomy_list_visible',
    errors: listVisibleTool.errors,
    handler: listVisibleTool.handler,
  },
  {
    name: 'astronomy_get_ephemeris',
    errors: getEphemerisTool.errors,
    handler: getEphemerisTool.handler,
  },
  {
    name: 'astronomy_get_satellite_passes',
    errors: getSatellitePassesTool.errors,
    handler: getSatellitePassesTool.handler,
  },
  { name: 'astronomy://body/{body}', errors: bodyResource.errors, handler: bodyResource.handler },
];

/**
 * Strip comments before scanning for call sites, so a reason named in prose — several
 * handlers document which resolver raises what — is never counted as a throw. Mirrors
 * how the linter reads `handler.toString()`.
 */
function strippedSource(handler: ContractCase['handler']): string {
  return String(handler)
    .replaceAll(/\/\*[\s\S]*?\*\//g, ' ')
    .replaceAll(/\/\/[^\n]*/g, ' ');
}

/**
 * True when the handler holds a literal `ctx.fail(<reason>` naming this reason. Both
 * quote styles count: the source is single-quoted, and the test transform re-emits
 * string literals double-quoted, so pinning one style would read every site as absent.
 */
function failsWith(source: string, reason: string): boolean {
  return source.includes(`ctx.fail('${reason}'`) || source.includes(`ctx.fail("${reason}"`);
}

describe.each(CONTRACT_CASES)('$name — every declared reason is producible', (c) => {
  const source = strippedSource(c.handler);

  it('declares at least one failure mode', () => {
    expect(c.errors?.length ?? 0).toBeGreaterThan(0);
  });

  it.each((c.errors ?? []).map((e) => [e.reason, e] as const))(
    '%s is thrown in the handler or marked thrownBy: service',
    (reason, entry) => {
      const thrownHere = failsWith(source, reason);
      const thrownBelow = entry.thrownBy === 'service';
      expect(
        thrownHere || thrownBelow,
        `reason "${reason}" has no literal ctx.fail('${reason}', …) in the handler and is not marked thrownBy: 'service'`,
      ).toBe(true);
      // A reason cannot be both — the marker says the handler is not where it comes from.
      expect(
        thrownHere && thrownBelow,
        `reason "${reason}" is marked thrownBy: 'service' yet thrown in the handler`,
      ).toBe(false);
    },
  );

  it.each((c.errors ?? []).map((e) => [e.reason, e] as const))(
    '%s keeps its advertised shape alongside any lint marker',
    (_reason, entry) => {
      expect(typeof entry.reason).toBe('string');
      expect(typeof entry.when).toBe('string');
      expect(typeof entry.recovery).toBe('string');
      expect(typeof entry.code).toBe('number');
      if (entry.thrownBy !== undefined) expect(entry.thrownBy).toBe('service');
    },
  );
});

/** The `recovery` string a definition declares for one of its contract reasons. */
function declaredRecovery(errors: readonly ErrorContract[] | undefined, reason: string): string {
  const entry = errors?.find((e) => e.reason === reason);
  if (!entry) throw new Error(`No contract entry declares reason "${reason}".`);
  return entry.recovery;
}

/** Read the `content[0]` text surface of a `CallToolResult`. */
function firstText(result: Awaited<ReturnType<typeof runToolContract>>): string {
  const block = result.content[0];
  return block && block.type === 'text' ? block.text : '';
}

/** Read the `structuredContent.error` surface of a `CallToolResult`. */
function errorEnvelope(result: Awaited<ReturnType<typeof runToolContract>>) {
  return (
    result.structuredContent as
      | { error?: { code?: number; data?: { reason?: string; recovery?: { hint?: string } } } }
      | undefined
  )?.error;
}

/**
 * A handler-thrown reason and a service-thrown one, driven through the production
 * rendering path. Both must land the declared hint on both surfaces and close the text
 * with the reason term a caller branches on — the `structuredContent` client reads
 * `data.reason`, the format()-only client reads it off the rendered tail.
 */
describe('declared recovery reaches both client surfaces', () => {
  it('carries a handler-thrown reason (find_events / incomplete_observer)', async () => {
    const result = await runToolContract(findEventsTool, {
      event: 'solar_eclipse',
      latitude: 41.9,
    });
    const hint = declaredRecovery(findEventsTool.errors, 'incomplete_observer');

    expect(result.isError).toBe(true);
    expect(errorEnvelope(result)?.code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(errorEnvelope(result)?.data?.reason).toBe('incomplete_observer');
    expect(errorEnvelope(result)?.data?.recovery?.hint).toBe(hint);
    expect(firstText(result)).toContain(`Recovery: ${hint}`);
    expect(firstText(result)).toContain('(reason incomplete_observer');
  });

  it('carries a service-thrown reason whose hint is written inline (find_events / shower_not_found)', async () => {
    // The shower lookup writes this hint at its throw site, with no ctx to read the contract
    // from, so only this equality keeps the declared recovery and the wire hint together.
    const result = await runToolContract(findEventsTool, {
      event: 'meteor_shower',
      start: '2026-01-01T00:00:00Z',
      shower: 'Draconids',
    });
    const hint = declaredRecovery(findEventsTool.errors, 'shower_not_found');

    expect(result.isError).toBe(true);
    expect(errorEnvelope(result)?.code).toBe(JsonRpcErrorCode.NotFound);
    expect(errorEnvelope(result)?.data?.reason).toBe('shower_not_found');
    expect(errorEnvelope(result)?.data?.recovery?.hint).toBe(hint);
    expect(firstText(result)).toContain(`Recovery: ${hint}`);
    expect(firstText(result)).toContain('(reason shower_not_found');
  });

  it('carries a service-thrown reason (get_sky_position / star_not_found)', async () => {
    const result = await runToolContract(getSkyPositionTool, { star: 'Betelgeuze', ...SEATTLE });
    const hint = declaredRecovery(getSkyPositionTool.errors, 'star_not_found');

    expect(result.isError).toBe(true);
    expect(errorEnvelope(result)?.code).toBe(JsonRpcErrorCode.NotFound);
    expect(errorEnvelope(result)?.data?.reason).toBe('star_not_found');
    expect(errorEnvelope(result)?.data?.recovery?.hint).toBe(hint);
    expect(firstText(result)).toContain(`Recovery: ${hint}`);
    expect(firstText(result)).toContain('(reason star_not_found');
  });

  it('carries the same service-thrown reason on a second tool (get_rise_set / star_not_found)', async () => {
    // lookupStar() writes this hint at its throw site, so every tool resolving a star through
    // it declares the same string — and only this equality keeps the two together.
    const result = await runToolContract(getRiseSetTool, { star: 'Toliman', ...SEATTLE });
    const hint = declaredRecovery(getRiseSetTool.errors, 'star_not_found');

    expect(result.isError).toBe(true);
    expect(errorEnvelope(result)?.code).toBe(JsonRpcErrorCode.NotFound);
    expect(errorEnvelope(result)?.data?.reason).toBe('star_not_found');
    expect(errorEnvelope(result)?.data?.recovery?.hint).toBe(hint);
    expect(firstText(result)).toContain(`Recovery: ${hint}`);
    expect(firstText(result)).toContain('(reason star_not_found');
  });

  it('leaves body_required from the service hintless, so find_events fills its own recovery', () => {
    // bodyRequired() takes no ctx and backs a reason the find_events handler gate also raises;
    // a hint written there would override the declared recovery on every path that reaches it.
    const err = captureThrown(() => {
      getEphemerisService().findEvents('opposition', {
        start: new Date('2026-01-01T00:00:00Z'),
        count: 1,
      });
    });
    expect(err?.code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(err?.data?.reason).toBe('body_required');
    expect(err?.data?.recovery).toBeUndefined();
  });

  it('carries a service-thrown reason whose hint is written inline (get_ephemeris / time_out_of_range)', async () => {
    // HorizonsService writes this hint at its throw site, with no ctx to read the contract
    // from, so only this equality keeps the declared recovery and the wire hint together.
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('No ephemeris for target "Mars" after A.D. 2599-DEC-31 23:58:50.8164 UT', {
            status: 200,
          }),
      ),
    );
    const result = await runToolContract(getEphemerisTool, {
      designation: '499',
      start: '9990-01-01T00:00:00Z',
      stop: '9990-01-02T00:00:00Z',
    });
    const hint = declaredRecovery(getEphemerisTool.errors, 'time_out_of_range');

    expect(result.isError).toBe(true);
    expect(errorEnvelope(result)?.code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(errorEnvelope(result)?.data?.reason).toBe('time_out_of_range');
    expect(errorEnvelope(result)?.data?.recovery?.hint).toBe(hint);
    expect(firstText(result)).toContain(`Recovery: ${hint}`);
    expect(firstText(result)).toContain('(reason time_out_of_range');
  });

  /**
   * The other service-thrown reasons whose hint is written at the throw site. `upstream` is
   * the Horizons response body that raises the reason; a reason raised before any request
   * has none.
   */
  interface InlineHintCase {
    input: Record<string, unknown>;
    reason: string;
    /** HTTP status the upstream body is served with; 200 when absent. */
    status?: number;
    tool: typeof findEventsTool | typeof getEphemerisTool;
    upstream?: string;
  }
  const DAY = { start: '2026-01-01T00:00:00Z', stop: '2026-01-02T00:00:00Z' };

  it.each<[string, InlineHintCase]>([
    [
      'find_events / invalid_body_pair',
      {
        tool: findEventsTool,
        input: { event: 'conjunction', body: 'jupiter', body2: 'jupiter' },
        reason: 'invalid_body_pair',
      },
    ],
    [
      'get_ephemeris / ambiguous_designation',
      {
        tool: getEphemerisTool,
        input: { designation: 'Mars', ...DAY },
        reason: 'ambiguous_designation',
        upstream: [
          ' Multiple major-bodies match string "MARS*"',
          '',
          '  ID#      Name                               Designation  IAU/aliases/other',
          '  -------  ---------------------------------- -----------  -------------------',
          '        4  Mars Barycenter',
          '      499  Mars',
        ].join('\n'),
      },
    ],
    [
      'get_ephemeris / observer_is_target',
      {
        tool: getEphemerisTool,
        input: { designation: '399', ...DAY, step: '1h' },
        reason: 'observer_is_target',
        upstream: 'Observer table for observer=target disallowed.',
      },
    ],
    [
      'get_ephemeris / invalid_step',
      {
        tool: getEphemerisTool,
        input: { designation: '433;', ...DAY, step: '2147483647d' },
        reason: 'invalid_step',
        upstream: 'STEP_SIZE too big, exceeds available span.',
      },
    ],
    [
      'get_ephemeris / request_rejected',
      {
        tool: getEphemerisTool,
        input: { designation: '433;', ...DAY, step: '1h' },
        reason: 'request_rejected',
        status: 400,
        upstream:
          '{"message":"invalid value specified for query parameter \'COMMAND\': invalid character(s) found (must be ASCII hex code 0x20-0x7f)","code":"400"}',
      },
    ],
  ])('carries a service-thrown reason whose hint is written inline (%s)', async (_site, c) => {
    if (c.upstream !== undefined) {
      const body = c.upstream;
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(body, { status: c.status ?? 200 })),
      );
    }
    const result = await runToolContract(c.tool, c.input as never);
    const hint = declaredRecovery(c.tool.errors, c.reason);

    expect(result.isError).toBe(true);
    expect(errorEnvelope(result)?.code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(errorEnvelope(result)?.data?.reason).toBe(c.reason);
    expect(errorEnvelope(result)?.data?.recovery?.hint).toBe(hint);
    expect(firstText(result)).toContain(`Recovery: ${hint}`);
    expect(firstText(result)).toContain(`(reason ${c.reason}`);
  });
});

/**
 * `EphemerisService.resolveTime()` is shared by several tools and takes no ctx, so it
 * cannot know which input field its caller exposes (`time` or `start`) or what next move
 * that tool documents. The recovery a caller is handed for an out-of-span instant must be
 * the one the calling tool declares, character for character, on both surfaces. Every
 * handler that calls `resolveTime()` needs a case here; one that starts calling it fails
 * the coverage check until it gets one.
 */
describe("time_out_of_range from resolveTime() sends the calling tool's declared recovery", () => {
  interface SpanCase {
    /** Builds the smallest valid input with the out-of-span instant in the time field. */
    input: (instant: string) => Record<string, unknown>;
    tool:
      | typeof findEventsTool
      | typeof getMoonPhaseTool
      | typeof getRiseSetTool
      | typeof getSatellitePassesTool
      | typeof getSkyPositionTool
      | typeof listVisibleTool;
  }

  const SPAN_CASES: Record<string, SpanCase> = {
    astronomy_get_sky_position: {
      tool: getSkyPositionTool,
      input: (time) => ({ body: 'mars', ...SEATTLE, time }),
    },
    astronomy_get_rise_set: {
      tool: getRiseSetTool,
      input: (start) => ({ body: 'sun', ...SEATTLE, start }),
    },
    astronomy_get_moon_phase: { tool: getMoonPhaseTool, input: (time) => ({ time }) },
    astronomy_find_events: {
      tool: findEventsTool,
      input: (start) => ({ event: 'equinox', start }),
    },
    astronomy_list_visible: { tool: listVisibleTool, input: (time) => ({ ...SEATTLE, time }) },
    astronomy_get_satellite_passes: {
      tool: getSatellitePassesTool,
      input: (start) => ({ norad_id: 25544, ...SEATTLE, start }),
    },
  };

  it('has a case for every handler that calls resolveTime()', () => {
    const callers = CONTRACT_CASES.filter((c) =>
      strippedSource(c.handler).includes('resolveTime('),
    ).map((c) => c.name);
    expect(Object.keys(SPAN_CASES).sort()).toEqual(callers.sort());
  });

  it.each(
    Object.entries(SPAN_CASES).flatMap(([name, c]) =>
      ['1850-01-01T00:00:00Z', '2101-01-01T00:00:00Z'].map(
        (instant) => [name, instant, c] as const,
      ),
    ),
  )('%s at %s', async (_name, instant, c) => {
    const fetchSpy = vi.fn(async () => new Response('unreachable', { status: 500 }));
    vi.stubGlobal('fetch', fetchSpy);
    const result = await runToolContract(c.tool, c.input(instant) as never);
    const hint = declaredRecovery(c.tool.errors, 'time_out_of_range');
    const recoveryLines = firstText(result)
      .split('\n')
      .filter((line) => line.startsWith('Recovery:'));

    expect(result.isError).toBe(true);
    expect(errorEnvelope(result)?.code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(errorEnvelope(result)?.data?.reason).toBe('time_out_of_range');
    expect(errorEnvelope(result)?.data?.recovery?.hint).toBe(hint);
    expect(recoveryLines).toEqual([`Recovery: ${hint}`]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

/**
 * Every handler-side `ctx.fail` that passes no recovery relies on the framework filling
 * the declared hint. Each case drives one such throw site through the production
 * rendering path, with no upstream reachable, so a site that stops reaching the wire
 * with its contract hint fails here by name.
 */
describe('a bare ctx.fail reaches the wire with its declared hint', () => {
  interface BareFailCase {
    input: Record<string, unknown>;
    reason: string;
    site: string;
    tool:
      | typeof findEventsTool
      | typeof getEphemerisTool
      | typeof getRiseSetTool
      | typeof getSatellitePassesTool
      | typeof getSkyPositionTool;
  }

  const CASES: BareFailCase[] = [
    {
      site: 'get_sky_position: neither body nor star',
      tool: getSkyPositionTool,
      input: { ...SEATTLE },
      reason: 'body_required',
    },
    {
      site: 'get_rise_set: neither body nor star',
      tool: getRiseSetTool,
      input: { ...SEATTLE },
      reason: 'body_required',
    },
    {
      site: 'find_events: body event without a body',
      tool: findEventsTool,
      input: { event: 'opposition', start: '2026-01-01T00:00:00Z' },
      reason: 'body_required',
    },
    {
      site: 'find_events: eclipse with one coordinate',
      tool: findEventsTool,
      input: { event: 'lunar_eclipse', start: '2026-01-01T00:00:00Z', longitude: 12.5 },
      reason: 'incomplete_observer',
    },
    {
      site: 'find_events: meteor shower with one coordinate',
      tool: findEventsTool,
      input: { event: 'meteor_shower', start: '2026-01-01T00:00:00Z', latitude: 51.5 },
      reason: 'incomplete_observer',
    },
    {
      site: 'get_satellite_passes: both norad_id and name',
      tool: getSatellitePassesTool,
      input: { norad_id: 25544, name: 'ISS (ZARYA)', ...SEATTLE },
      reason: 'invalid_target',
    },
    {
      site: 'get_ephemeris: unparseable start',
      tool: getEphemerisTool,
      input: { designation: '433;', start: '2026-02-30T00:00:00Z' },
      reason: 'invalid_time',
    },
    {
      site: 'get_ephemeris: unparseable stop',
      tool: getEphemerisTool,
      input: { designation: '433;', start: '2026-02-01T00:00:00Z', stop: '2026-02-30T00:00:00Z' },
      reason: 'invalid_time',
    },
    {
      site: 'get_ephemeris: stop before start',
      tool: getEphemerisTool,
      input: { designation: '433;', start: '2026-02-02T00:00:00Z', stop: '2026-02-01T00:00:00Z' },
      reason: 'invalid_time_range',
    },
    {
      site: 'get_ephemeris: latitude without longitude',
      tool: getEphemerisTool,
      input: { designation: '433;', latitude: SEATTLE.latitude },
      reason: 'incomplete_observer',
    },
    {
      site: 'get_ephemeris: observer elevation Horizons refuses',
      tool: getEphemerisTool,
      input: { designation: '433;', ...SEATTLE, elevation: 40_000_000 },
      reason: 'invalid_elevation',
    },
    {
      site: 'get_ephemeris: malformed step',
      tool: getEphemerisTool,
      input: { designation: '433;', step: 'fortnightly' },
      reason: 'invalid_step',
    },
  ];

  it.each(CASES.map((c) => [c.site, c] as const))('%s', async (_site, c) => {
    const fetchSpy = vi.fn(async () => new Response('unreachable', { status: 500 }));
    vi.stubGlobal('fetch', fetchSpy);
    const result = await runToolContract(c.tool, c.input as never);
    const hint = declaredRecovery(c.tool.errors, c.reason);

    expect(result.isError).toBe(true);
    expect(errorEnvelope(result)?.data?.reason).toBe(c.reason);
    expect(errorEnvelope(result)?.data?.recovery?.hint).toBe(hint);
    expect(firstText(result)).toContain(`Recovery: ${hint.replaceAll('`', '\\`')}`);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
