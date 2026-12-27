/**
 * @fileoverview JPL close approaches to Earth and the matching Horizons targets.
 * @module mcp-server/tools/definitions/find-close-approaches.tool
 */
import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline } from '@cyanheads/mcp-ts-core/utils';
import { getServerConfig } from '@/config/server-config.js';
import { parseIsoInstant } from '@/services/ephemeris/iso-time.js';
import { closeApproaches } from '@/services/jpl/close-approaches.js';
import { PACER_SHED_ERROR } from '@/services/jpl/jpl-client.js';

const cap = 1000;
const sort = z.enum(['date', 'distance', 'size']);
const approach = z.object({
  designation: z.string().describe('Primary designation from JPL.'),
  full_name: z.string().describe('JPL name and designation including any fragment suffix.'),
  ephemeris_designation: z
    .string()
    .describe('Use as designation in astronomy_get_ephemeris for sky positions.'),
  time_utc: z
    .string()
    .describe('Nominal approach time from the TDB Julian date, rounded to the nearest UTC minute.'),
  time_uncertainty: z
    .string()
    .describe('JPL three-sigma time uncertainty, [days_]hours:minutes, possibly an upper bound.'),
  distance_au: z.number().describe('Nominal center-to-center distance in astronomical units.'),
  distance_lunar: z
    .number()
    .describe('Nominal distance in mean Earth–Moon distances of 384,400 km.'),
  distance_min_au: z.number().describe('Lower distance estimate in au.'),
  distance_max_au: z.number().describe('Upper distance estimate in au.'),
  relative_velocity_km_s: z
    .number()
    .describe('Speed relative to Earth in km/s at closest approach.'),
  absolute_magnitude: z
    .number()
    .nullable()
    .describe('Absolute magnitude H, or null when unavailable.'),
  diameter_km: z.number().nullable().describe('Diameter in km, or null when unavailable.'),
});

/** Registered alongside the ephemeris tool when Horizons is enabled. */
export const findCloseApproachesTool = tool('astronomy_find_close_approaches', {
  title: 'astronomy-mcp-server: find close approaches',
  description:
    'Find asteroids and comets passing near Earth with the JPL Small-Body Database. Defaults to the next 60 days within 0.05 au, also for one object. Pass ephemeris_designation to astronomy_get_ephemeris for sky positions. Keep the returned start and stop when paging. Times use the last known leap-second offset for future dates and approximate UTC by UT1 before 1972. Available with ASTRONOMY_ENABLE_HORIZONS.',
  annotations: { readOnlyHint: true, openWorldHint: true, idempotentHint: true },
  input: z.object({
    start: z
      .string()
      .optional()
      .describe('Inclusive ISO 8601 start. Defaults to now. Zone-free dates and times are UTC.'),
    stop: z
      .string()
      .optional()
      .describe(
        'Inclusive ISO 8601 end. Defaults to 60 days after start. Filters apply to the encounter time at second resolution.',
      ),
    max_distance_au: z
      .number()
      .positive()
      .default(0.05)
      .describe('Maximum approach distance in astronomical units. Default 0.05.'),
    designation: z
      .string()
      .optional()
      .describe(
        'One number or provisional designation, e.g. 99942, 2004 MN4 or 1P. Also accepts 433 Eros, 1P/Halley, 433; and DES=1P;CAP. Omit for all asteroids and comets.',
      ),
    sort: sort
      .default('date')
      .describe(
        'Earliest first (date), closest first (distance), or ascending absolute magnitude H (size), a size proxy with missing H first.',
      ),
    limit: z
      .number()
      .int()
      .positive()
      .default(20)
      .describe('Records per page. Defaults to 20, capped at 1000 with a notice.'),
    offset: z
      .number()
      .int()
      .nonnegative()
      .default(0)
      .describe('Zero-based record offset, default 0. Continue with next_offset.'),
  }),
  output: z.object({
    start: z.string().describe('Search start in UTC.'),
    stop: z.string().describe('Search end in UTC.'),
    max_distance_au: z.number().describe('Maximum distance applied in au.'),
    designation: z
      .string()
      .optional()
      .describe('Object selector sent to JPL for a single-object search.'),
    sort: sort.describe('Order applied to the search.'),
    limit: z.number().describe('Page size after clamping.'),
    offset: z.number().describe('Zero-based starting record.'),
    next_offset: z
      .number()
      .optional()
      .describe('Offset for the next page, omitted on the last page.'),
    approaches: z
      .array(approach.describe('An encounter with Earth.'))
      .describe('Matching approaches on this page, in the selected order.'),
  }),
  enrichment: {
    totalCount: z.number().describe('Total approaches matching the filters before paging.'),
    notice: z.string().optional().describe('Page cap and catalog identification caveats.'),
  },
  errors: [
    PACER_SHED_ERROR,
    {
      reason: 'invalid_time',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'A supplied date or time is invalid.',
      recovery: 'Use real ISO 8601 dates with four-digit years, such as 2027-08-07.',
    },
    {
      reason: 'invalid_time_range',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'The stop precedes the start.',
      recovery: 'Choose a stop at or after the start.',
    },
    {
      reason: 'body_not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'JPL cannot identify the designation or the supplied name contradicts the result.',
      recovery:
        'Pass the object number or provisional designation, e.g. 99942 or 2004 MN4, instead of a name alone.',
      thrownBy: 'service',
    },
    {
      reason: 'request_rejected',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'JPL refused the query parameters.',
      recovery: 'Check the dates, distance in au and object designation before trying again.',
      thrownBy: 'service',
    },
    {
      reason: 'cad_unavailable',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'JPL is unavailable or its response cannot be interpreted.',
      recovery: 'Retry in a few minutes. If this persists, check JPL CAD data availability.',
      retryable: true,
      thrownBy: 'service',
    },
  ],
  async handler(input, ctx) {
    const start = input.start ? parseIsoInstant(input.start) : new Date();
    if (!start || start.getUTCFullYear() < 1 || start.getUTCFullYear() > 9999)
      throw ctx.fail('invalid_time', 'Invalid start date.');
    const stop = input.stop
      ? parseIsoInstant(input.stop)
      : new Date(start.getTime() + 60 * 86400000);
    if (!stop || stop.getUTCFullYear() < 1 || stop.getUTCFullYear() > 9999)
      throw ctx.fail('invalid_time', 'Invalid stop date.');
    if (stop < start) throw ctx.fail('invalid_time_range');
    const limit = Math.min(cap, input.limit);
    const { rows, total, selector, nameUnchecked } = await closeApproaches(
      { ...input, start, stop, limit },
      getServerConfig().requestTimeoutMs,
      ctx,
    );
    const next = input.offset + rows.length;
    ctx.enrich.total(total);
    const notes = [];
    if (!rows.length)
      notes.push(
        total
          ? 'This offset is past the last result.'
          : 'No close approaches match this window and distance.',
      );
    if (input.limit > cap)
      notes.push(`Requested ${input.limit} approaches. The page limit is ${cap}.`);
    if (nameUnchecked)
      notes.push(
        'This page has no records to check the supplied name against. The search used the designation alone.',
      );
    if (notes.length) ctx.enrich.notice(notes.join(' '));
    return {
      start: start.toISOString(),
      stop: stop.toISOString(),
      max_distance_au: input.max_distance_au,
      ...(selector ? { designation: selector } : {}),
      sort: input.sort,
      limit,
      offset: input.offset,
      ...(next < total ? { next_offset: next } : {}),
      approaches: rows,
    };
  },
  format: (r) => {
    const lines = [
      `## Earth close approaches${r.designation ? ` for ${escapeMarkdownInline(r.designation)}` : ''}`,
      `${r.start} to ${r.stop} · within ${r.max_distance_au} au · sort ${r.sort} · limit ${r.limit} · offset ${r.offset}`,
    ];
    for (const a of r.approaches)
      lines.push(
        `- ${a.time_utc} (uncertainty ${escapeMarkdownInline(a.time_uncertainty)}) · ${escapeMarkdownInline(a.full_name)} · designation ${escapeMarkdownInline(a.designation)} · ephemeris_designation ${escapeMarkdownInline(a.ephemeris_designation)} · ${a.distance_au} au (${a.distance_lunar} lunar distances), range ${a.distance_min_au}–${a.distance_max_au} au · ${a.relative_velocity_km_s} km/s · H ${a.absolute_magnitude ?? 'unknown'} · diameter ${a.diameter_km === null ? 'unknown' : `${a.diameter_km} km`}`,
      );
    if (r.next_offset !== undefined)
      lines.push(`Continue with offset ${r.next_offset} and the same dates, filters and sort.`);
    return [{ type: 'text', text: lines.join('\n') }];
  },
});
