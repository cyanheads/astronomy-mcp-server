/**
 * @fileoverview JPL Small-Body Database close approaches to Earth, CAD API 1.5.
 * @module services/jpl/close-approaches
 */
import { type Context, z } from '@cyanheads/mcp-ts-core';
import {
  invalidParams,
  McpError,
  notFound,
  serviceUnavailable,
} from '@cyanheads/mcp-ts-core/errors';
import { approachBound, approachMinute } from './approach-time.js';
import { matchesTarget, parseDesignation } from './designation.js';
import { fetchJplText, isJplInterruption } from './jpl-client.js';

const AU_KM = 149597870.7;
const LUNAR_DISTANCE_KM = 384400;
const decimal = z.string().trim().min(1).pipe(z.coerce.number());
const record = z.object({
  des: z.string().trim().min(1),
  fullname: z.string().trim().min(1),
  jd: decimal.pipe(z.number().min(1721426).max(5373484.5)),
  t_sigma_f: z.string().trim().min(1),
  dist: decimal,
  dist_min: decimal,
  dist_max: decimal,
  v_rel: decimal,
  h: decimal.nullable(),
  diameter: decimal.nullable(),
});
const response = z.object({
  signature: z.object({ version: z.literal('1.5') }),
  count: z.int().nonnegative(),
  total: z.int().nonnegative(),
  fields: z.array(z.string()).optional(),
  data: z.array(z.array(z.unknown())).optional(),
});
const missingObject = z.object({
  message: z.enum(['invalid designation', 'specified object was not found']),
});

function unavailable(cause?: unknown) {
  return serviceUnavailable(
    'JPL close-approach data could not be retrieved or interpreted.',
    { reason: 'cad_unavailable' },
    { cause: cause instanceof Error ? cause : undefined },
  );
}

function page(text: string, offset: number, limit: number) {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (cause) {
    throw unavailable(cause);
  }
  const parsed = response.safeParse(raw);
  if (!parsed.success) throw unavailable(parsed.error);
  const { fields, data, count, total } = parsed.data;
  if (
    count !== (data?.length ?? 0) ||
    count > limit ||
    count > Math.max(0, total - offset) ||
    (!count && offset < total)
  )
    throw unavailable();
  if (!count) return { total, rows: [] };
  if (!fields || !data || new Set(fields).size !== fields.length) throw unavailable();
  const rows = data.map((cells) => {
    if (cells.length !== fields.length) throw unavailable();
    const item = record.safeParse(
      Object.fromEntries(fields.map((key, index) => [key, cells[index]])),
    );
    if (!item.success) throw unavailable(item.error);
    const r = item.data;
    // CAD omits the comet prefix in provisional designations and keeps fragment IDs in des.
    const comet = /^(?:\d+[PD]|[CPDX])\//i.test(r.fullname);
    return {
      designation: r.des,
      full_name: r.fullname,
      ephemeris_designation: comet ? `DES=${r.des};CAP;NOFRAG` : `${r.des};`,
      time_utc: approachMinute(r.jd),
      time_uncertainty: r.t_sigma_f,
      distance_au: r.dist,
      distance_lunar: (r.dist * AU_KM) / LUNAR_DISTANCE_KM,
      distance_min_au: r.dist_min,
      distance_max_au: r.dist_max,
      relative_velocity_km_s: r.v_rel,
      absolute_magnitude: r.h,
      diameter_km: r.diameter,
    };
  });
  return { rows, total };
}

const sortFields = { date: 'date', distance: 'dist', size: 'h' } as const;
interface Search {
  designation?: string | undefined;
  limit: number;
  max_distance_au: number;
  offset: number;
  sort: keyof typeof sortFields;
  start: Date;
  stop: Date;
}

function missing() {
  return notFound('JPL could not identify that small body.', { reason: 'body_not_found' });
}

/** Fetch just the selected page. CAD rejects the all-object neo filter together with des. */
export async function closeApproaches(query: Search, timeoutMs: number, ctx: Context) {
  const url = new URL('https://ssd-api.jpl.nasa.gov/cad.api');
  const target = query.designation?.trim() ? parseDesignation(query.designation) : undefined;
  if (target && !target.selector) throw missing();
  url.search = new URLSearchParams({
    'date-min': approachBound(query.start),
    'date-max': approachBound(query.stop),
    'dist-max': String(query.max_distance_au),
    sort: sortFields[query.sort],
    limit: String(query.limit),
    'limit-from': String(query.offset),
    fullname: 'true',
    diameter: 'true',
    ...(target ? { des: target.selector } : { neo: 'false' }),
  }).toString();
  let text: string;
  try {
    text = await fetchJplText(url.href, timeoutMs, ctx);
  } catch (err) {
    if (isJplInterruption(err, ctx)) throw err;
    if (!(err instanceof McpError) || err.data?.status !== 400) throw unavailable(err);
    let detail: unknown = err.data.body;
    if (typeof detail === 'string') {
      try {
        detail = JSON.parse(detail);
      } catch (cause) {
        if (!(cause instanceof SyntaxError)) throw cause;
      }
    }
    if (target && missingObject.safeParse(detail).success) throw missing();
    throw invalidParams('JPL rejected the close-approach search.', {
      reason: 'request_rejected',
    });
  }
  const { rows, total } = page(text, query.offset, query.limit);
  const name = target?.name;
  if (name && rows.some((row) => !matchesTarget(name, row.full_name))) throw missing();
  return { rows, total, selector: target?.selector, nameUnchecked: !!target?.name && !rows.length };
}
