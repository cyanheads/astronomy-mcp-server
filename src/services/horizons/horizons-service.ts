/**
 * @fileoverview HorizonsService — gated extension wrapping the keyless JPL Horizons
 *   HTTP API for small-body (asteroid/comet) and spacecraft ephemerides that the
 *   in-process major-body engine cannot cover. The only network-touching code here
 *   besides the satellite extension: it carries its own timeout + retry boundary and
 *   degrades loudly (throws serviceUnavailable / notFound / invalidParams), never
 *   substituting core output. Parses the OBSERVER ephemeris table between Horizons' $$SOE/$$EOE markers.
 * @module services/horizons/horizons-service
 */

import type { Context } from '@cyanheads/mcp-ts-core';
import { invalidParams, McpError, serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import {
  Body,
  Constellation,
  Equator,
  Horizon,
  KM_PER_AU,
  Observer,
  RAD2DEG,
} from 'astronomy-engine';
import { BODY_META } from '../ephemeris/body-data.js';
import type { ObserverInput, SkyCondition } from '../ephemeris/types.js';
import { fetchJplText, isJplInterruption } from '../jpl/jpl-client.js';
import {
  AMBIGUOUS_DESIGNATION_RECOVERY,
  designationError,
  MAX_DESIGNATION_CANDIDATES,
  REQUEST_REJECTED_RECOVERY,
} from './designation-errors.js';
import type { EphemerisPoint, EphemerisResult } from './types.js';

/**
 * The line Horizons prints instead of an ephemeris when a name matches several major bodies
 * or spacecraft, e.g. `Multiple major-bodies match string "MARS*"` for `Mars`. A table of the
 * candidates follows, one per line, keyed by the ID number that selects each one.
 */
const MAJOR_BODY_MULTI_MATCH = /Multiple major-bodies match string/;

/** One body a multi-match listed: the ID number that selects it, and the name Horizons printed. */
interface DesignationCandidate {
  id: string;
  name: string;
}

/**
 * Read the candidate table under Horizons' multi-match line. The table is fixed-width under
 * a separator of dash runs, one run per column; the ID# and Name columns are the first two.
 * A long name fills its column and the gap after it, so the name runs up to where the next
 * column starts, cut there exactly as Horizons cut it. Rows run until the first line with
 * no ID number in the ID# column.
 */
function multiMatchCandidates(text: string): DesignationCandidate[] {
  const lines = text.split('\n');
  const separatorAt = lines.findIndex((line) => {
    const trimmed = line.trim();
    return trimmed.includes(' ') && /^[- ]+$/.test(trimmed);
  });
  if (separatorAt === -1) return [];
  const columns = [...(lines[separatorAt] ?? '').matchAll(/-+/g)].map((m) => ({
    from: m.index,
    to: m.index + m[0].length,
  }));
  const [idColumn, nameColumn, nextColumn] = columns;
  if (!idColumn || !nameColumn) return [];
  const candidates: DesignationCandidate[] = [];
  for (const line of lines.slice(separatorAt + 1)) {
    // An ID right-aligned in its column can start before the dashes do, so read from 0.
    const id = line.slice(0, idColumn.to).trim();
    if (!/^-?\d+$/.test(id)) break;
    candidates.push({ id, name: line.slice(nameColumn.from, nextColumn?.from).trim() });
  }
  return candidates;
}

/**
 * The line Horizons prints when the requested span leaves the target's data, e.g.
 * `No ephemeris for target "Mars" after A.D. 2599-DEC-31 23:58:50.8164 UT`. Captures the
 * target name, the direction, and the bound (era included) exactly as Horizons wrote them.
 */
const OUT_OF_SPAN =
  /^No ephemeris for target "([^"]*)" (prior to|after) ((?:A\.D\.|B\.C\.) \S.*?)[ \t]*$/m;

/**
 * Recovery hint for a span outside the target's data, byte-identical to the `recovery`
 * the tool declares for `time_out_of_range`. The bound itself rides in the message.
 */
const OUT_OF_SPAN_RECOVERY =
  "Move start and stop inside the target's Horizons data span — the message names the bound the request crossed — then retry.";

/**
 * The refusal Horizons prints when STEP_SIZE spans more than the target's whole data span,
 * e.g. `2147483647d` for 433 Eros. Which steps that is depends on the target, so it cannot
 * be checked before the request.
 */
const STEP_TOO_BIG = /STEP_SIZE too big/;

/** Horizons checks the projected length and the inclusive output count separately. */
const OUTPUT_LENGTH_EXCEEDED =
  /^(?:Output length exceeded, \d+ times requested, max\. is \d+|Projected output length \(~\d+\) exceeds \d+ -- change step-size)[ \t]*$/m;

/** Recovery for both projected and actual row limits, also advertised by the tool. */
export const OUTPUT_LENGTH_RECOVERY =
  'Lower limit or shorten the span by moving stop closer to start. Keep the same step to preserve the sampling interval.';

/** Recovery hint for an over-long step, byte-identical to the tool's `invalid_step` recovery. */
const INVALID_STEP_RECOVERY =
  'Pass step as a count up to 2147483647 plus m, h, d, mo, or y — for example "10m", "1h", or "1d" — and shorter than the span of data Horizons holds for the target, then retry.';

/**
 * The refusal Horizons prints when the target is the body the observer stands on — every
 * request here observes from Earth, so this is a target that resolves to Earth.
 */
const OBSERVER_IS_TARGET = /Observer table for observer=target disallowed/;

/** Recovery hint for Earth as the target, byte-identical to the tool's declared recovery. */
const OBSERVER_IS_TARGET_RECOVERY =
  'Choose a target other than Earth: this tool observes from Earth, geocentric or from the supplied latitude and longitude, and Horizons computes no ephemeris of the observer’s own body.';

/**
 * How Horizons names a request parameter whose value it refuses with HTTP 400, e.g.
 * `invalid value specified for query parameter 'COMMAND': invalid character(s) found (must be
 * ASCII hex code 0x20-0x7f)`. The capture is the parameter name.
 */
const REFUSED_PARAMETER = /query parameter '([A-Z_]+)'/;

/** The tool input each refusable Horizons query parameter carries. */
const PARAMETER_INPUTS: Partial<Record<string, string>> = {
  COMMAND: 'designation',
  START_TIME: 'start',
  STOP_TIME: 'stop',
  STEP_SIZE: 'step',
  SITE_COORD: 'the observer coordinates',
};

/**
 * The header line naming the object Horizons resolved, e.g.
 * "Target body name: 433 Eros (A898 PA)              {source: JPL#659}". The capture is
 * the name alone, without the padding and the trailing `{source: …}` tag.
 */
const TARGET_BODY_NAME = /^Target body name:[ \t]*(.*?)[ \t]*(?:\{source:[^}]*\})?[ \t]*$/m;

/**
 * Read Horizons' S-O-T `/r` code as the morning/evening vocabulary `max_elongation` events
 * use. Per the Horizons column definitions, `/L` means the target leads the Sun, rising and
 * setting before it (morning sky), and `/T` that it trails, rising and setting after it
 * (evening sky). `/?` — aligned with the Sun's center, as the Sun itself always is — names
 * no side, and neither does a missing or unreadable code.
 */
function sunSideVisibility(code: string | undefined): EphemerisPoint['visibility'] {
  if (code === '/L') return 'morning';
  if (code === '/T') return 'evening';
  return null;
}

const MONTHS = new Map(
  ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].map(
    (name, i) => [name, String(i + 1).padStart(2, '0')],
  ),
);

const SOLAR_FLAGS = new Map<string, SkyCondition>([
  ['*', 'daylight'],
  ['C', 'civil_twilight'],
  ['N', 'nautical_twilight'],
  ['A', 'astronomical_twilight'],
  ['', 'dark'],
]);

/**
 * Rise, maximum elevation, transit and set markers replace the Moon flag.
 * Estimate the refracted upper limb only for those rows, assuming a spherical Earth.
 */
function moonAboveHorizon(flag: string, timeUtc: string, site: ObserverInput): boolean | null {
  if (flag === 'm') return true;
  if (flag === '') return false;
  if (flag !== 'r' && flag !== 'e' && flag !== 't' && flag !== 's') return null;

  const observer = new Observer(site.latitude, site.longitude, site.elevation);
  const date = new Date(timeUtc);
  const moon = Equator(Body.Moon, date, observer, true, true);
  const center = Horizon(date, observer, moon.ra, moon.dec).altitude;
  const radius = Math.asin(BODY_META.moon.meanRadiusKm / (moon.dist * KM_PER_AU)) * RAD2DEG;
  const elevationKm = Math.max(0, site.elevation) / 1000;
  const dip = Math.acos(6371 / (6371 + elevationKm)) * RAD2DEG;
  return center + radius + 34 / 60 + dip >= 0;
}

/** Missing trailing cells, empty cells and Horizons' "n.a." carry no number. */
function numeric(cell: string | undefined): number | null {
  if (cell === undefined) return null;
  const value = Number.parseFloat(cell);
  return Number.isFinite(value) ? value : null;
}

export class HorizonsService {
  constructor(
    private readonly baseUrl: string,
    private readonly timeoutMs: number,
  ) {}

  /**
   * Fetch an OBSERVER ephemeris for a small body. When an observer is supplied the
   * coordinates are topocentric and alt/az is included; otherwise geocentric.
   * Retains up to the tool's applied page limit and detects a row beyond it.
   */
  async ephemeris(
    designation: string,
    start: string,
    stop: string,
    step: string,
    limit: number,
    ctx: Context,
    observer?: ObserverInput,
  ): Promise<EphemerisResult> {
    const url = this.buildUrl(designation, start, stop, step, observer);

    let text: string;
    try {
      text = await fetchJplText(url, this.timeoutMs, ctx);
    } catch (err) {
      if (isJplInterruption(err, ctx)) throw err;
      /**
       * fetchWithTimeout throws a status-mapped McpError on any non-2xx whose data
       * carries raw upstream internals (status/statusText/body plus the legacy
       * statusCode/responseBody aliases), and a Timeout McpError when its own deadline
       * fires. Horizons signals a genuine no-match with a 200 body (handled in parse); its
       * one deterministic HTTP refusal is a 400 for a parameter value it will not accept,
       * which no retry changes, so that becomes a typed input refusal naming the input.
       * Everything else is horizons_unavailable. Either way the error is rebuilt with clean
       * data so nothing upstream leaks to the client: the captured body echoes the query,
       * so the data is replaced rather than forwarded.
       */
      if (err instanceof McpError && err.data?.status === 400) {
        throw this.requestRejected(designation, err);
      }
      throw serviceUnavailable(
        `Failed to fetch an ephemeris for "${designation}" from JPL Horizons.`,
        {
          reason: 'horizons_unavailable',
          recovery: { hint: 'JPL Horizons is degraded or timed out; retry in a few minutes.' },
        },
        { cause: err instanceof Error ? err : undefined },
      );
    }

    return this.parse(designation, step, text, observer, limit);
  }

  /** Build the Horizons GET URL with quoted, URL-encoded parameters. */
  private buildUrl(
    designation: string,
    start: string,
    stop: string,
    step: string,
    observer?: ObserverInput,
  ): string {
    const params = new URLSearchParams({
      format: 'text',
      COMMAND: `'${designation}'`,
      EPHEM_TYPE: 'OBSERVER',
      CENTER: observer ? "'coord@399'" : "'500@399'",
      START_TIME: `'${start}'`,
      STOP_TIME: `'${stop}'`,
      STEP_SIZE: `'${step}'`,
      // Keep the column order in sync with parseRow. Only a site gets azimuth/elevation.
      QUANTITIES: observer ? "'1,4,9,20,23,25'" : "'1,9,20,23,25'",
      CSV_FORMAT: 'YES',
      ANG_FORMAT: 'DEG',
      EXTRA_PREC: 'YES',
      // ISO 8601 dates are proleptic Gregorian. Horizons' default mixed calendar reads a
      // date before 1582-10-15 as Julian — 1500-01-01 lands on Gregorian 1500-01-10 — and
      // labels its rows the same way, so START_TIME, STOP_TIME, and every row's date
      // would name instants other than the ones computed. One calendar end to end;
      // after 1582-10-15 the two agree and nothing changes.
      CAL_TYPE: 'GREGORIAN',
    });
    if (observer) {
      params.set('COORD_TYPE', 'GEODETIC');
      // SITE_COORD is E-longitude, latitude, height(km): "lon,lat,km".
      params.set(
        'SITE_COORD',
        `'${observer.longitude},${observer.latitude},${(observer.elevation / 1000).toFixed(6)}'`,
      );
      // APPARENT toggles refraction correction and defaults to AIRLESS, so without it
      // the elevation column is geometric while altitude_degrees is advertised as
      // refraction-corrected — a gap that widens toward the horizon, where a caller
      // reads rise and set off that column. Horizons applies the toggle to Earth
      // topocentric requests only, which is this branch, and the core sky-position
      // tools already report refracted altitude.
      params.set('APPARENT', 'REFRACTED');
    }
    return `${this.baseUrl}?${params.toString()}`;
  }

  /**
   * Parse the CSV OBSERVER table between $$SOE and $$EOE. A response with no table is
   * matched against the refusals Horizons gives identically on every attempt, each typed
   * so the caller is not told to retry; only an answer none of them explains falls to
   * the retryable outage. Refusals the tool prevents before the request — a date it
   * cannot read, a stop not after start, a step count it cannot read, a blank target, an
   * observer altitude out of range — are not matched here.
   */
  private parse(
    designation: string,
    step: string,
    text: string,
    observer: ObserverInput | undefined,
    limit: number,
  ): EphemerisResult {
    const hasBlock = text.includes('$$SOE');
    if (!hasBlock && OUTPUT_LENGTH_EXCEEDED.test(text)) {
      throw invalidParams('JPL Horizons refused this page because it exceeds its row limit.', {
        reason: 'output_length_exceeded',
        recovery: { hint: OUTPUT_LENGTH_RECOVERY },
      });
    }
    if (!hasBlock && STEP_TOO_BIG.test(text)) {
      throw invalidParams(
        `Step "${step}" is longer than the span of data JPL Horizons holds for "${designation}".`,
        { reason: 'invalid_step', recovery: { hint: INVALID_STEP_RECOVERY } },
      );
    }
    if (!hasBlock && OBSERVER_IS_TARGET.test(text)) {
      throw invalidParams(
        `"${designation}" resolves to Earth, the body the observer is on, and JPL Horizons has no observer table for it.`,
        { reason: 'observer_is_target', recovery: { hint: OBSERVER_IS_TARGET_RECOVERY } },
      );
    }
    const outOfSpan = hasBlock ? null : OUT_OF_SPAN.exec(text);
    if (outOfSpan) {
      const [, target, direction, bound] = outOfSpan;
      throw invalidParams(`Horizons has no ephemeris for ${target} ${direction} ${bound}.`, {
        reason: 'time_out_of_range',
        recovery: { hint: OUT_OF_SPAN_RECOVERY },
      });
    }
    if (!hasBlock && MAJOR_BODY_MULTI_MATCH.test(text)) {
      throw this.ambiguousDesignation(designation, multiMatchCandidates(text));
    }
    if (!hasBlock) {
      const refusal = designationError(designation, text);
      if (refusal) throw refusal;
    }

    const soe = text.indexOf('$$SOE');
    const eoe = text.indexOf('$$EOE');
    if (soe === -1 || eoe === -1) {
      throw serviceUnavailable(
        'JPL Horizons returned an unexpected response with no ephemeris block.',
        {
          reason: 'horizons_unavailable',
          recovery: {
            hint: 'Horizons may be degraded or rejected the request; retry in a few minutes.',
          },
        },
      );
    }

    const rows = text.slice(soe + 5, eoe).split('\n');
    const points: EphemerisPoint[] = [];
    let truncated = false;
    let dropped = 0;
    for (const row of rows) {
      if (row.trim().length === 0) continue;
      if (points.length >= limit) {
        truncated = true;
        break;
      }
      const point = this.parseRow(row, observer);
      if (point) points.push(point);
      else dropped++;
    }

    if (points.length === 0) {
      throw serviceUnavailable('JPL Horizons returned an ephemeris block with no usable rows.', {
        reason: 'horizons_unavailable',
        recovery: {
          hint: 'No row carried a time, a position, and a distance. Confirm the designation resolves to a single record and that the step and time span are ones Horizons accepts; if they are, retry in a few minutes.',
        },
      });
    }

    const targetName = TARGET_BODY_NAME.exec(text)?.[1];
    return {
      designation,
      points,
      truncated,
      dropped,
      ...(targetName ? { targetName } : {}),
    };
  }

  /**
   * A name matching several major bodies is a fixed answer, not an outage: Horizons lists
   * the same candidates every time, so the error hands them over for the caller to pick
   * one ID from. The list is capped, and the message says so when it is.
   */
  private ambiguousDesignation(designation: string, matched: DesignationCandidate[]): McpError {
    const candidates = matched.slice(0, MAX_DESIGNATION_CANDIDATES);
    const listing = candidates.map((c) => `${c.id} (${c.name})`).join(', ');
    const message =
      matched.length === 0
        ? `"${designation}" matches several JPL Horizons major bodies.`
        : matched.length > candidates.length
          ? `"${designation}" matches ${matched.length} JPL Horizons major bodies. The first ${candidates.length}: ${listing}.`
          : `"${designation}" matches ${matched.length} JPL Horizons major bodies: ${listing}.`;
    return invalidParams(message, {
      reason: 'ambiguous_designation',
      recovery: { hint: AMBIGUOUS_DESIGNATION_RECOVERY },
      ...(matched.length > 0 ? { match_count: matched.length, candidates } : {}),
    });
  }

  /**
   * A 400 names the query parameter Horizons refused; the error names the tool input that
   * parameter carries, and neither Horizons' text nor the HTTP details reach the client.
   */
  private requestRejected(designation: string, err: McpError): McpError {
    const body = typeof err.data?.body === 'string' ? err.data.body : '';
    const parameter = REFUSED_PARAMETER.exec(body)?.[1];
    const input = (parameter && PARAMETER_INPUTS[parameter]) ?? 'a request parameter';
    return invalidParams(
      `JPL Horizons refused the request for "${designation}": it rejected the value sent for ${input}.`,
      { reason: 'request_rejected', recovery: { hint: REQUEST_REJECTED_RECOVERY } },
      { cause: err },
    );
  }

  /**
   * Parse one CSV row (CSV_FORMAT YES). The column layout depends on whether an
   * observer was supplied, because buildUrl requests azimuth/elevation (QUANTITIES
   * '4') only for a topocentric observer:
   *   date, solar flag, lunar flag, RA, Dec, [Az, El], APmag, S-brt, delta, deldot,
   *   S-O-T, /r, T-O-M, MN_Illu%.
   * A comet's APmag and S-brt columns are its T-mag and N-mag. Columns 1-2 are the
   * solar-presence and lunar-presence flags (`*` daylight at the site; `m` the Moon's upper
   * limb at or above the horizon), both blank for a geocentric request. `/r` is a
   * code, not a number — `/L`, `/T`, or `/?`.
   * Returns null for any row that does not carry a time, a position, and a distance —
   * such a row is not an ephemeris point, and the caller counts the discards. S-O-T and
   * `/r` take no part in that: a row without them is a point with both null.
   */
  private parseRow(row: string, observer?: ObserverInput): EphemerisPoint | null {
    const cols = row.split(',');
    const [, solar, lunar] = cols;
    if (solar === undefined || lunar === undefined) return null;
    // Column 0 is the calendar date; columns 1-2 are presence flags (often blank).
    const dateStr = cols[0]?.trim();
    if (!dateStr) return null;
    const time = this.parseHorizonsDate(dateStr);
    if (!time) return null;

    const ra = numeric(cols[3]);
    const dec = numeric(cols[4]);
    const magnitudeIndex = observer ? 7 : 5;
    const delta = numeric(cols[magnitudeIndex + 2]);
    const moonPercent = numeric(cols[magnitudeIndex + 7]);

    // Distance is as load-bearing as the position: without it the row is not a point.
    if (ra == null || dec == null || delta == null) return null;

    const raHours = ra / 15; // Horizons RA is in degrees; convert to sidereal hours.
    // Constellation() takes J2000 (EQJ) coordinates, which quantity 1's astrometric ICRF RA/Dec are.
    const constellation = Constellation(raHours, dec);
    const point: EphemerisPoint = {
      timeUtc: time,
      raHours,
      decDegrees: dec,
      distanceAu: delta,
      magnitude: numeric(cols[magnitudeIndex]),
      constellation: { abbreviation: constellation.symbol, name: constellation.name },
      sunElongationDegrees: numeric(cols[magnitudeIndex + 4]),
      visibility: sunSideVisibility(cols[magnitudeIndex + 5]?.trim()),
      moonSeparationDegrees: numeric(cols[magnitudeIndex + 6]),
      moonIlluminatedFraction: moonPercent === null ? null : moonPercent / 100,
    };
    if (observer) {
      point.skyCondition = SOLAR_FLAGS.get(solar.trim()) ?? null;
      point.moonAboveHorizon = moonAboveHorizon(lunar.trim(), time, observer);
      const azimuth = numeric(cols[5]);
      const altitude = numeric(cols[6]);
      if (altitude !== null && azimuth !== null) {
        point.altitudeDegrees = altitude;
        point.azimuthDegrees = azimuth;
      }
    }
    return point;
  }

  /**
   * Convert a Horizons calendar date to ISO 8601 UTC. The OBSERVER table emits
   * "2024-Apr-08 18:00" (HH:MM) at hour/day steps and "…18:00:00.0000" at finer
   * steps, so seconds are optional. A START_TIME carrying a fraction of a second comes
   * back on every row ("2026-Jan-01 00:00:30.500"), and the fraction is kept — rounded to
   * the millisecond an ISO instant holds — so `time_utc` names the instant Horizons
   * computed, and a resume start derived from it stays on the caller's time grid.
   * Horizons dates are always UT — parse them as UTC explicitly; never let a bare
   * string fall to local-time `new Date(...)`.
   */
  private parseHorizonsDate(raw: string): string | null {
    const cleaned = raw.replace(/^A\.D\.\s*/, '').trim();
    const match = cleaned.match(
      /^(\d{4})-([A-Za-z]{3})-(\d{2})\s+(\d{2}):(\d{2})(?::(\d{2}))?(?:\.(\d+))?/,
    );
    if (!match) {
      // Append Z so an unzoned fallback string is read as UTC, not host-local time.
      const d = new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(cleaned) ? cleaned : `${cleaned}Z`);
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
    const [, year, monName, day, hh, mm, ss, fraction] = match;
    const monNum = monName ? MONTHS.get(monName) : undefined;
    if (!monNum) return null;
    const iso = `${year}-${monNum}-${day}T${hh}:${mm}:${ss ?? '00'}Z`;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    // Added to the epoch rather than written into the string, so a fraction that rounds up
    // to a whole second carries into the next minute instead of naming second 60.
    const ms = fraction === undefined ? 0 : Math.round(Number(`0.${fraction}`) * 1000);
    if (ms) d.setTime(d.getTime() + ms);
    return d.toISOString();
  }
}

// --- Init / accessor pattern ------------------------------------------------

let _service: HorizonsService | undefined;

/** Initialize the Horizons service with the configured endpoint and timeout. */
export function initHorizonsService(baseUrl: string, timeoutMs: number): void {
  _service = new HorizonsService(baseUrl, timeoutMs);
}

/** Accessor — throws if not initialized (the gate is off). */
export function getHorizonsService(): HorizonsService {
  if (!_service) {
    throw new Error('HorizonsService not initialized — enable ASTRONOMY_ENABLE_HORIZONS');
  }
  return _service;
}
