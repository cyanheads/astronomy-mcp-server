/**
 * @fileoverview astronomy_get_ephemeris — gated extension. Ephemeris for a small body
 *   (asteroid/comet) or spacecraft via JPL Horizons. Covers what the in-process
 *   major-body engine cannot. Registered only when ASTRONOMY_ENABLE_HORIZONS is set.
 * @module mcp-server/tools/definitions/get-ephemeris.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline } from '@cyanheads/mcp-ts-core/utils';
import { getServerConfig } from '@/config/server-config.js';
import { SkyPositionOutput } from '@/mcp-server/tools/definitions/get-sky-position.tool.js';
import { ListVisibleOutput } from '@/mcp-server/tools/definitions/list-visible.tool.js';
import { num, pct, sig } from '@/mcp-server/tools/format-numbers.js';
import { timezoneInput } from '@/mcp-server/tools/observer-inputs.js';
import { getEphemerisService } from '@/services/ephemeris/ephemeris-service.js';
import { parseIsoInstant } from '@/services/ephemeris/iso-time.js';
import {
  AMBIGUOUS_DESIGNATION_RECOVERY,
  BODY_NOT_FOUND_RECOVERY,
  REQUEST_REJECTED_RECOVERY,
} from '@/services/horizons/designation-errors.js';
import {
  getHorizonsService,
  OUTPUT_LENGTH_RECOVERY,
} from '@/services/horizons/horizons-service.js';
import { matchesTarget, parseDesignation } from '@/services/jpl/designation.js';
import { PACER_SHED_ERROR } from '@/services/jpl/jpl-client.js';

const DEFAULT_PAGE_LIMIT = 200;
const DEFAULT_STEP = '1h';

/** Reserve one of Horizons' 90,000 inclusive samples for continuation detection. */
const MAX_PAGE_LIMIT = 89_999;

/**
 * The calendar years JPL Horizons reads from the ISO 8601 date this tool sends, measured
 * against its START_TIME parser. An expanded year past 9999 comes back "Cannot interpret
 * date", a negative one is refused in favor of BC notation, and a year below 0100 is read
 * as a two-digit year — `0099` as 1999 — so the request would answer for a different
 * instant without saying so.
 */
const MIN_HORIZONS_YEAR = 100;
const MAX_HORIZONS_YEAR = 9999;

/**
 * The open range of observer altitudes Horizons accepts, in meters: it answers "Observer
 * geodetic altitude must be MORE than -20 km" and "LESS than 40000 km" outside it.
 */
const MIN_OBSERVER_ELEVATION_M = -20_000;
const MAX_OBSERVER_ELEVATION_M = 40_000_000;

/**
 * Accepted `step` shape: a positive count followed by one of Horizons' step units —
 * m (minutes), h (hours), d (days), mo (months), y (years). `mo` precedes `m` in the
 * alternation so "1mo" reads as months rather than a minute step with a stray
 * character. An optional single space is tolerated because Horizons itself writes
 * "1 d". Anything else — a bare number, an unsupported unit, or free text — is a
 * caller mistake that would otherwise be spent on an upstream request and come back
 * mislabelled as a Horizons outage. The count and unit are captured because the
 * truncation notice has to advance the last returned instant by exactly one step.
 */
const STEP_PATTERN = /^([1-9]\d*) ?(mo|[mhdy])$/i;

/**
 * The largest step count Horizons reads: a count past a signed 32-bit integer comes back
 * "Cannot read numeric value", whatever the unit.
 */
const MAX_STEP_COUNT = 2_147_483_647;

/** Milliseconds in one unit of each fixed-duration step. */
const FIXED_STEP_MS = { m: 60_000, h: 3_600_000, d: 86_400_000 } as const;

/**
 * How many single months or years a calendar advance moves past a period that lacks the
 * day of the month. A month step needs at most one — the month after any 30-day month or
 * February has 31 days — and a Feb-29 year step at most seven, when a non-leap century
 * year falls in the run (2097 to 2104).
 */
const MAX_CALENDAR_SLIDES = 7;

/** A validated `step`: how many of which unit. */
interface ParsedStep {
  count: number;
  unit: 'm' | 'h' | 'd' | 'mo' | 'y';
}

/** Split a `step` into its count and unit, or undefined when it is not one this tool accepts. */
function parseStep(step: string): ParsedStep | undefined {
  const match = STEP_PATTERN.exec(step);
  if (!match?.[1] || !match[2]) return undefined;
  const count = Number(match[1]);
  if (count > MAX_STEP_COUNT) return undefined;
  return { count, unit: match[2].toLowerCase() as ParsedStep['unit'] };
}

/**
 * The row Horizons prints one `step` after the row at `instant`, or undefined when that
 * instant cannot be computed (it leaves the `Date` range).
 *
 * Minute, hour, and day steps are fixed durations. Month and year steps are calendar
 * stepping: per Horizons' API documentation the output "will follow the calendar based
 * on the starting date", and a period that does not carry that day of the month
 * produces no row — "if a start date on the 31st is requested, output will only occur
 * for months having 31 days". A plain field increment is wrong there, because
 * JavaScript rolls Jan 31 forward into Mar 3, an instant Horizons never prints. Horizons
 * advances the step count from the previous row and, when that lands on a missing day,
 * moves on one month or year at a time until the day exists — 5mo from Jan 31 prints
 * Jul 31, 3y from 2024-02-29 prints 2028-02-29 — and the next row steps from there.
 * Skipping whole steps instead agrees only at a count of one and otherwise resumes a
 * page past rows Horizons would have printed.
 */
function nextStepInstant(instant: string, step: ParsedStep): string | undefined {
  const from = new Date(instant);
  if (Number.isNaN(from.getTime())) return undefined;
  if (step.unit === 'm' || step.unit === 'h' || step.unit === 'd') {
    const next = new Date(from.getTime() + step.count * FIXED_STEP_MS[step.unit]);
    return Number.isNaN(next.getTime()) ? undefined : next.toISOString();
  }
  const dayOfMonth = from.getUTCDate();
  for (let slide = 0; slide <= MAX_CALENDAR_SLIDES; slide++) {
    const next = new Date(from.getTime());
    if (step.unit === 'mo') next.setUTCMonth(next.getUTCMonth() + step.count + slide);
    else next.setUTCFullYear(next.getUTCFullYear() + step.count + slide);
    if (next.getUTCDate() === dayOfMonth) return next.toISOString();
  }
  return undefined;
}

/**
 * The STOP_TIME to send for one page: one sample past the applied limit when that
 * comes before the requested stop, otherwise the requested stop.
 *
 * Horizons includes STOP_TIME and refuses spans beyond either its projected or actual
 * row limit. Request just one extra row to detect continuation. The walk stops at the
 * requested stop, and a step it cannot advance leaves the request as asked.
 */
function pageStop(
  start: string,
  stop: string,
  step: ParsedStep,
  limit: number,
): { stop: string; bounded: boolean } {
  const stopMs = Date.parse(stop);
  if (step.unit === 'm' || step.unit === 'h' || step.unit === 'd') {
    const lookaheadMs = Date.parse(start) + limit * step.count * FIXED_STEP_MS[step.unit];
    return lookaheadMs < stopMs
      ? { stop: new Date(lookaheadMs).toISOString(), bounded: true }
      : { stop, bounded: false };
  }

  let instant: string | undefined = start;
  for (let row = 1; row <= limit; row++) {
    instant = nextStepInstant(instant, step);
    if (instant === undefined || new Date(instant).getTime() >= stopMs) {
      return { stop, bounded: false };
    }
  }
  return { stop: instant, bounded: true };
}

/** Whether an instant falls in a calendar year Horizons reads as written. */
function isHorizonsYear(instant: Date): boolean {
  const year = instant.getUTCFullYear();
  return year >= MIN_HORIZONS_YEAR && year <= MAX_HORIZONS_YEAR;
}

export const EphemerisOutput = z.object({
  designation: z.string().describe('The body designation echoed from the request.'),
  target_name: z
    .string()
    .optional()
    .describe(
      "The object JPL Horizons resolved the designation to, from its 'Target body name' header — compare it with the intended object, since a bare name can resolve to a different one. Absent when Horizons' response names no target.",
    ),
  points: z
    .array(
      z
        .object({
          time_utc: z.string().describe('Step instant in ISO 8601 UTC.'),
          time_local: z
            .string()
            .optional()
            .describe('Same instant with the local UTC offset, present when a timezone applies.'),
          ra_hours: z
            .number()
            .describe(
              'Right ascension in sidereal hours [0,24), astrometric ICRF (J2000) as JPL Horizons reports it — not the apparent of-date right ascension astronomy_get_sky_position returns. Pass ra_hours and dec_degrees to astronomy_get_sky_position or astronomy_get_rise_set for a single fixed direction without orbit tracking.',
            ),
          dec_degrees: z
            .number()
            .describe(
              'Declination in degrees [-90,90], astrometric ICRF (J2000), the same frame as ra_hours. Use both together in astronomy_get_sky_position or astronomy_get_rise_set for a single fixed direction without orbit tracking.',
            ),
          distance_au: z.number().describe('Observer-to-body distance in astronomical units.'),
          magnitude: z
            .number()
            .nullable()
            .describe('Apparent magnitude, or null when Horizons omits it for this body.'),
          constellation: SkyPositionOutput.shape.constellation.describe(
            "The constellation the body falls within at this step, found from the row's own ra_hours and dec_degrees.",
          ),
          sun_elongation_degrees: z
            .number()
            .nullable()
            .describe(
              "Angular distance from the Sun in degrees [0,180], the Sun-observer-target (S-O-T) angle JPL Horizons reports, seen from the observer when latitude and longitude are supplied and from Earth's center otherwise. 0 for the Sun itself. Null when Horizons supplies no value for the row.",
            ),
          visibility: z
            .enum(['morning', 'evening'])
            .nullable()
            .describe(
              "Whether the body sits in the morning or evening sky, from the /r code Horizons prints beside S-O-T: morning when the body leads the Sun (/L — it rises and sets before the Sun), evening when it trails (/T — it rises and sets after). Null when Horizons reports it aligned with the Sun's center (/?), as for the Sun itself, or prints no code. Horizons judges lead and trail by Earth's daily rotation, so for a body nearly opposite the Sun this can differ from the ecliptic-longitude rule astronomy_find_events uses for max_elongation.",
            ),
          moon_separation_degrees: z
            .number()
            .nullable()
            .describe(
              'Target-observer-Moon angle in degrees from Horizons (T-O-M), from the site or Earth’s center. Null when unavailable.',
            ),
          moon_illuminated_fraction: z
            .number()
            .nullable()
            .describe(
              'Fraction of the Moon’s disk illuminated as seen from the site or Earth’s center (MN_Illu% divided by 100). Null when unavailable.',
            ),
          sky_condition: ListVisibleOutput.shape.sky_condition
            .nullable()
            .optional()
            .describe(
              'Horizons solar presence at the observer’s site. Omitted for geocentric rows and null for an unknown flag.',
            ),
          moon_above_horizon: z
            .boolean()
            .nullable()
            .optional()
            .describe(
              'Whether the Moon’s refracted upper limb reaches the site horizon. When target events replace the Horizons flag, estimated from the topocentric upper limb with 34 arcminutes of refraction and spherical horizon dip above sea level (Earth radius 6371 km). Omitted for geocentric rows and null for an unknown flag.',
            ),
          altitude_degrees: z
            .number()
            .optional()
            .describe(
              'Refraction-corrected altitude in degrees. Present only when an observer was supplied.',
            ),
          azimuth_degrees: z
            .number()
            .optional()
            .describe(
              'Azimuth in degrees (0=N, 90=E, 180=S, 270=W). Present only when an observer was supplied.',
            ),
        })
        .describe(
          'One ephemeris step with position, constellation, Sun and Moon angles, and lunar illumination. Site rows add alt/az, sky condition and Moon visibility.',
        ),
    )
    .describe('Time-series of positions, one per step, in chronological order.'),
});

export type EphemerisOutputType = z.infer<typeof EphemerisOutput>;

export const getEphemerisTool = tool('astronomy_get_ephemeris', {
  title: 'astronomy-mcp-server: get small-body ephemeris',
  description: `Fetch a time-series ephemeris for a small body (asteroid or comet) or spacecraft from JPL Horizons — RA/Dec, distance, apparent magnitude, the constellation, and the angle from the Sun with its morning or evening side over a span, plus Moon separation and illumination. A timezone adds local times without changing UTC inputs or paging. RA/Dec are astrometric ICRF (J2000), the frame of modern star charts, so they differ from the apparent of-date values astronomy_get_sky_position returns by precession, nutation, and aberration — a gap that grows with distance from the year 2000. This covers objects the in-process major-body set cannot. Use catalog forms such as "433 Eros", "1P/Halley" and "3I/ATLAS", explicit Horizons commands or a negative spacecraft SPK-ID. Check target_name: the bare name "Eros" finds Kerberos, while "Eros;" searches small bodies only. Ambiguous names such as "Halley" or "Mars" return candidate records or IDs. \`start\` and \`stop\` are ISO 8601 UTC dates in the Gregorian calendar, extended before 1582, in years 0100 through 9999; \`stop\` must not be before \`start\`, and a \`stop\` equal to \`start\` returns the single row at that instant. \`step\` is a count plus a unit of m, h, d, mo, or y, such as "1d", "1h", or "10m". Supplying observer latitude/longitude yields topocentric coordinates and adds alt/az, sky condition and whether the Moon is up — supply both or neither. This is a gated, network-backed extension (JPL Horizons is keyless but rate-limited and best-effort). Each page defaults to ${DEFAULT_PAGE_LIMIT} rows. Set \`limit\` to choose the page size, up to ${MAX_PAGE_LIMIT}. When the span continues, the notice names the exact \`start\` for the next page and supplies the original stop if it was defaulted. Horizons includes the start instant, so using the notice avoids repeating a sample. Splitting the range into smaller adjacent spans works too; keep the same step either way so no sample is lost.`,
  annotations: { readOnlyHint: true, openWorldHint: true, idempotentHint: true },
  input: z.object({
    designation: z
      .string()
      .regex(/\S/, 'designation must not be blank.')
      .describe(
        'JPL Horizons target. Use "433 Eros", "433;" or "Eros;" for an asteroid, "1P/Halley" or "DES=1P;CAP;NOFRAG" for a periodic comet, or "-48" for Hubble. Explicit commands containing ; or = pass through unchanged. "Halley" matches multiple records. "Mars" matches multiple major bodies (planet ID "499"). Check target_name for bare names. Earth ("399") is rejected. Catalog names such as "6P/d\'Arrest" and "2867 Šteins" use their identifiers. The resulting command cannot contain an apostrophe, which the Horizons search cannot match, or a character outside printable ASCII, which Horizons refuses. Look up designations at ssd.jpl.nasa.gov/tools/sbdb_lookup.html.',
      ),
    latitude: z
      .number()
      .min(-90)
      .max(90)
      .optional()
      .describe(
        'Observer latitude in decimal degrees — supply together with longitude for topocentric coordinates and alt/az. Supplying one without the other is rejected.',
      ),
    longitude: z
      .number()
      .min(-180)
      .max(180)
      .optional()
      .describe(
        'Observer longitude in decimal degrees. Supply together with latitude; one without the other is rejected.',
      ),
    elevation: z
      .number()
      .default(0)
      .describe(
        'Observer elevation in meters above sea level. Default 0. With latitude and longitude it must be greater than -20000 and less than 40000000 — the observer altitudes Horizons accepts; a geocentric request ignores it.',
      ),
    timezone: timezoneInput,
    start: z
      .string()
      .optional()
      .describe(
        'Ephemeris start as an ISO 8601 UTC string, e.g. "2024-01-01T00:00:00Z", in years 0100 through 9999 — the calendar years JPL Horizons reads. Dates are Gregorian, extended before 1582. Defaults to now. A value with no zone designator is read as UTC, not the local zone of the server process.',
      ),
    stop: z
      .string()
      .optional()
      .describe(
        'Ephemeris stop as an ISO 8601 UTC string in years 0100 through 9999, at or after start — equal to start returns the single row at that instant. Defaults to 24 hours after start. A value with no zone designator is read as UTC, not the local zone of the server process.',
      ),
    step: z
      .string()
      .default(DEFAULT_STEP)
      .describe(
        'Step size as a positive count up to 2147483647 plus a unit of m (minutes), h (hours), d (days), mo (months), or y (years), e.g. "10m", "1h", "1d". Default "1h".',
      ),
    limit: z
      .number()
      .int()
      .positive()
      .default(DEFAULT_PAGE_LIMIT)
      .describe(
        `Rows per page. Defaults to ${DEFAULT_PAGE_LIMIT}. Values above ${MAX_PAGE_LIMIT} are clamped with a notice.`,
      ),
  }),
  output: EphemerisOutput,
  enrichment: {
    truncated: z
      .boolean()
      .describe(
        'True when the requested span continues past the returned rows. The notice gives the resume start and any defaulted stop.',
      ),
    shown: z.number().describe('Number of ephemeris rows returned.'),
    cap: z.number().describe('The applied rows-per-page limit after defaulting or clamping.'),
    dropped: z
      .number()
      .optional()
      .describe(
        'Rows Horizons returned that carried no usable time, position, or distance and were dropped. Present only when at least one row was dropped, in which case the series has gaps and is shorter than the requested step count.',
      ),
    notice: z
      .string()
      .optional()
      .describe(
        'Reports a clamped limit, how to retrieve remaining samples, and any rows dropped during parsing when applicable.',
      ),
  },
  errors: [
    PACER_SHED_ERROR,
    {
      reason: 'invalid_timezone',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'The timezone is not an IANA zone this runtime knows.',
      recovery: 'Pass a valid IANA timezone like America/Los_Angeles or UTC.',
      thrownBy: 'service',
    },
    {
      reason: 'invalid_time',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'The start or stop timestamp is not a parseable ISO 8601 instant, names a calendar date that does not exist (e.g. 2026-02-30), or falls outside years 0100 through 9999, the calendar years JPL Horizons reads.',
      recovery:
        'Pass start and stop as ISO 8601 UTC timestamps naming real calendar dates in years 0100 through 9999, e.g. 2024-01-01T00:00:00Z, then retry.',
    },
    {
      reason: 'invalid_time_range',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'The resolved stop instant is before the resolved start instant.',
      recovery:
        'Pass a stop at or after start — equal for a single instant — or omit stop for a 24-hour span, then retry.',
    },
    {
      reason: 'incomplete_observer',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'Exactly one of latitude and longitude was supplied.',
      recovery:
        'Supply latitude and longitude together for a topocentric ephemeris, or omit both for a geocentric one.',
    },
    {
      reason: 'invalid_elevation',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'An observer (latitude and longitude) was supplied with an elevation of -20000 m or less, or 40000000 m or more — outside the observer altitudes JPL Horizons accepts.',
      recovery:
        'Pass elevation in meters greater than -20000 and less than 40000000, or omit latitude and longitude for a geocentric ephemeris, which ignores elevation.',
    },
    {
      reason: 'invalid_step',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'The step is not a positive count followed by a unit of m, h, d, mo, or y, its count is past 2147483647, or Horizons reports it longer than the span of data it holds for the target.',
      // Verbatim the hint HorizonsService throws with for a step longer than the target's data.
      recovery:
        'Pass step as a count up to 2147483647 plus m, h, d, mo, or y — for example "10m", "1h", or "1d" — and shorter than the span of data Horizons holds for the target, then retry.',
    },
    {
      reason: 'time_out_of_range',
      code: JsonRpcErrorCode.InvalidParams,
      when: "The requested span falls outside the target's Horizons data span. The message names the bound Horizons reported, e.g. after A.D. 2599-DEC-31 for Mars.",
      // Verbatim the hint HorizonsService throws with.
      recovery:
        "Move start and stop inside the target's Horizons data span — the message names the bound the request crossed — then retry.",
      thrownBy: 'service',
    },
    {
      reason: 'body_not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'JPL Horizons has no match, the catalog name conflicts with the resolved target, or the command contains an apostrophe, which the Horizons search cannot match, or a character outside printable ASCII, which Horizons refuses.',
      recovery: BODY_NOT_FOUND_RECOVERY,
    },
    {
      reason: 'ambiguous_designation',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'A name matches multiple Horizons major bodies, spacecraft or small-body records (e.g. Halley). The message lists up to 20 candidates and the total.',
      recovery: AMBIGUOUS_DESIGNATION_RECOVERY,
      thrownBy: 'service',
    },
    {
      reason: 'observer_is_target',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'The designation resolves to Earth (e.g. "399"), the body every request here observes from.',
      // Verbatim the hint HorizonsService throws with.
      recovery:
        'Choose a target other than Earth: this tool observes from Earth, geocentric or from the supplied latitude and longitude, and Horizons computes no ephemeris of the observer’s own body.',
      thrownBy: 'service',
    },
    {
      reason: 'request_rejected',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'JPL Horizons rejected a request parameter with HTTP 400 or reported a designation syntax error with HTTP 200.',
      recovery: REQUEST_REJECTED_RECOVERY,
      thrownBy: 'service',
    },
    {
      reason: 'output_length_exceeded',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'JPL Horizons refused the actual or projected number of rows in the page.',
      recovery: OUTPUT_LENGTH_RECOVERY,
      thrownBy: 'service',
    },
    {
      reason: 'horizons_unavailable',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'JPL Horizons failed after retries or omitted the requested sample or the target name needed for verification.',
      retryable: true,
      recovery: 'JPL Horizons is degraded or timed out; retry in a few minutes.',
    },
  ],

  async handler(input, ctx) {
    const svc = getHorizonsService();
    const ephemeris = getEphemerisService();
    const zone = ephemeris.resolveTimezone(input.timezone || getServerConfig().defaultTimezone);
    /**
     * Validate caller-supplied timestamps before they reach `new Date(...).toISOString()`,
     * which throws an opaque RangeError on an unparseable string, and before a day-of-month
     * that does not exist rolls silently forward into the next month. Shares the calendar
     * check with the core resolveTime() but deliberately not the method itself — JPL
     * Horizons covers historical and future epochs far outside its 1900–2100 high-accuracy
     * span, so the only years this tool rejects are the ones Horizons cannot read (below).
     */
    const startInstant = input.start ? parseIsoInstant(input.start) : new Date();
    if (startInstant === undefined) {
      throw ctx.fail(
        'invalid_time',
        `Invalid start "${input.start}". Expected an ISO 8601 instant naming a real calendar date, e.g. 2024-01-01T00:00:00Z.`,
      );
    }
    /**
     * Derive the default span and order the range from the parsed instants, never from a
     * second `new Date()` on the caller's string. `parseIsoInstant` anchors a zoneless
     * timestamp to UTC, which is the frame Horizons reads a zoneless `START_TIME` in; a
     * raw re-parse read it in the host's zone instead, so the generated `STOP_TIME` moved
     * with the deployment and landed in a different frame than the start it came from.
     */
    const stopInstant = !input.stop
      ? new Date(startInstant.getTime() + 24 * 3600 * 1000)
      : parseIsoInstant(input.stop);
    if (stopInstant === undefined) {
      throw ctx.fail(
        'invalid_time',
        `Invalid stop "${input.stop}". Expected an ISO 8601 instant naming a real calendar date, e.g. 2024-01-02T00:00:00Z.`,
      );
    }
    /**
     * Horizons receives the parsed instants, never the caller's strings. It cannot read a
     * numeric UTC offset ("…T00:00:00-05:00" comes back "Cannot interpret date"), and an
     * offset or zone designator only ever mattered for which instant the string names —
     * which the parse has already settled.
     */
    const start = startInstant.toISOString();
    const stop = stopInstant.toISOString();
    /**
     * The year check runs on the instants actually sent, so a default stop carried past
     * 9999 by the 24-hour span is caught the same as one the caller wrote — and the
     * message says it is the default, since the caller never passed it. Sending either
     * would cost an upstream request to learn nothing, or — below 0100 — answer for a
     * different century.
     */
    const stopNote = input.stop ? '' : ' (the default, 24 hours after start)';
    for (const [name, instant, iso, note] of [
      ['start', startInstant, start, ''],
      ['stop', stopInstant, stop, stopNote],
    ] as const) {
      if (!isHorizonsYear(instant)) {
        throw ctx.fail(
          'invalid_time',
          `${name} "${iso}"${note} is outside years 0100 through 9999, the calendar years JPL Horizons reads.`,
        );
      }
    }
    if (stopInstant.getTime() < startInstant.getTime()) {
      throw ctx.fail('invalid_time_range', `stop "${stop}" is before start "${start}".`);
    }
    /**
     * A stop equal to start asks for one row, as when the only remaining sample is at stop.
     * Horizons refuses equal bounds. A 1 ms window can collapse to its closing instant
     * for fractional historical timestamps. Keep a 2 ms gap where the calendar permits
     * it, still far shorter than the smallest allowed step (one minute).
     */
    const singleInstant = stopInstant.getTime() === startInstant.getTime();
    const closingStop = singleInstant
      ? new Date(Math.min(startInstant.getTime() + 2, Date.UTC(MAX_HORIZONS_YEAR + 1, 0, 1) - 1))
      : stopInstant;
    if (singleInstant && closingStop <= startInstant) {
      throw ctx.fail(
        'invalid_time',
        `start and stop "${start}" leave no later instant in year 9999 to close the request, the last calendar year JPL Horizons reads.`,
      );
    }
    /**
     * Horizons reads COMMAND inside single quotes with no escape for one within it, so an
     * apostrophe ends the designation early and the search runs on the text before it.
     * Sent unquoted, the whole name reaches the search and still matches nothing. No form
     * of the name reaches the object; its designation form resolves instead.
     */
    const { command, name } = parseDesignation(input.designation);
    if (command.includes("'")) {
      throw ctx.fail(
        'body_not_found',
        `Designation "${input.designation}" contains an apostrophe, which the JPL Horizons search cannot match. Use a record-resolving form instead, such as "DES=6P;CAP" for 6P/d'Arrest.`,
      );
    }
    /**
     * Horizons refuses any COMMAND character outside printable ASCII with HTTP 400 — an
     * accented name, a typographic apostrophe, a control character — so no spelling with one
     * reaches the search; the object's number or designation form does.
     */
    if (/[^\x20-\x7e]/.test(command)) {
      throw ctx.fail(
        'body_not_found',
        `Designation "${input.designation}" contains a character outside printable ASCII, the only characters JPL Horizons accepts. Use a record-resolving form instead, such as "2867;" for the asteroid 2867 Šteins or "DES=6P;CAP" for the comet 6P/d'Arrest.`,
      );
    }
    /**
     * A lone coordinate used to fall through to a geocentric query, silently dropping
     * the observer the caller asked for along with the alt/az columns it would have
     * produced. Reject the pair instead of reinterpreting the request.
     */
    const hasLatitude = input.latitude !== undefined;
    const hasLongitude = input.longitude !== undefined;
    if (hasLatitude !== hasLongitude) {
      throw ctx.fail(
        'incomplete_observer',
        `Observer ${hasLatitude ? 'latitude' : 'longitude'} was supplied without ${hasLatitude ? 'longitude' : 'latitude'}.`,
      );
    }
    /**
     * Horizons refuses an observer altitude of -20 km or less, or 40,000 km or more. The
     * range binds only a topocentric request — elevation places an observer, and a
     * geocentric request has none — so it is checked here rather than in the schema,
     * which would also reject geocentric calls that never send it.
     */
    if (
      hasLatitude &&
      (input.elevation <= MIN_OBSERVER_ELEVATION_M || input.elevation >= MAX_OBSERVER_ELEVATION_M)
    ) {
      throw ctx.fail(
        'invalid_elevation',
        `Observer elevation ${input.elevation} m is outside the range JPL Horizons accepts for an observer: more than ${MIN_OBSERVER_ELEVATION_M} and less than ${MAX_OBSERVER_ELEVATION_M} meters.`,
      );
    }
    const stepText = input.step || DEFAULT_STEP;
    const step = parseStep(stepText);
    if (!step) {
      throw ctx.fail(
        'invalid_step',
        `Invalid step "${input.step}". Expected a positive count up to 2147483647 plus m, h, d, mo, or y, e.g. "10m".`,
      );
    }
    const observer =
      input.latitude !== undefined && input.longitude !== undefined
        ? { latitude: input.latitude, longitude: input.longitude, elevation: input.elevation }
        : undefined;

    const limit = Math.min(input.limit, MAX_PAGE_LIMIT);
    const page = singleInstant
      ? { stop: closingStop.toISOString(), bounded: false }
      : pageStop(start, stop, step, limit);
    const result = await svc.ephemeris(command, start, page.stop, stepText, limit, ctx, observer);
    if (name && !result.targetName) {
      throw ctx.fail(
        'horizons_unavailable',
        `JPL Horizons returned no target name to verify designation "${input.designation}".`,
      );
    }
    if (name && result.targetName && !matchesTarget(name, result.targetName)) {
      throw ctx.fail(
        'body_not_found',
        `The name in designation "${input.designation}" does not match the resolved Horizons target "${result.targetName}".`,
      );
    }
    /**
     * A single-instant request returns at most the row at `start`. Horizons closes some
     * year-step spans with an extra row at STOP_TIME when the next on-series instant falls
     * past it. A synthetic closing instant is not a sample the caller asked for.
     */
    const points = singleInstant ? result.points.filter((p) => p.timeUtc === start) : result.points;
    if (singleInstant && points.length === 0) {
      throw ctx.fail(
        'horizons_unavailable',
        `JPL Horizons omitted the requested sample at ${start}.`,
      );
    }
    ctx.log.info('Fetched Horizons ephemeris', {
      designation: input.designation,
      points: points.length,
    });

    /**
     * The service marks a page truncated when it sees a row past the cap. Under a bounded
     * stop that row is the last one requested, so a dropped row leaves the cap unreached
     * with nothing after it — yet the series still continues whenever one step past the
     * last point lies inside the requested span. A closing row in the short window of a
     * single-instant call is outside the requested span and never signals a continuation.
     */
    const endsAt = points.at(-1)?.timeUtc;
    const nextRow = endsAt === undefined ? undefined : nextStepInstant(endsAt, step);
    const truncated =
      !singleInstant &&
      (result.truncated ||
        (page.bounded &&
          nextRow !== undefined &&
          new Date(nextRow).getTime() <= stopInstant.getTime()));
    /**
     * Every advertised continuation has to be a call that succeeds, so a page that ends
     * inside the span never resumes past its stop. One step past the last row computes
     * beyond the stop only when the omitted row is one Horizons prints at STOP_TIME off the
     * series — a year step closes with a row on its stop date when the next on-series
     * instant falls past it — and that row is exactly the single instant a resume at the
     * stop returns.
     */
    const endsInside = endsAt !== undefined && new Date(endsAt).getTime() < stopInstant.getTime();
    const resumeFrom =
      endsInside && nextRow !== undefined && new Date(nextRow).getTime() > stopInstant.getTime()
        ? stop
        : nextRow;

    /**
     * `truncated`/`shown`/`cap` are required, so every call populates them or the
     * effective-output parse fails.
     * `dropped` rides along only when a row was discarded, which takes a response
     * whose layout disagrees with the one the parse expects — Horizons pads a
     * quantity it cannot supply with "n.a." rather than shortening the row — so a
     * `0` on every healthy call would be noise on the advertised surface.
     *
     * Join the caveats in one notice because enrichment writers replace earlier values.
     */
    const caveats: string[] = [];
    if (input.limit > limit) {
      caveats.push(`Requested limit ${input.limit} exceeds the maximum; applied limit ${limit}.`);
    }
    if (truncated) {
      /**
       * Horizons includes START_TIME. Advance the resume instant so adjacent pages
       * never repeat the last returned sample, even when a dropped row shortens a page.
       */
      // Otherwise the next call would compute a new 24-hour span from its new start.
      const resumeStop = input.stop ? '' : ` and stop set to ${stop}`;
      caveats.push(
        `Capped at ${limit} rows${endsAt ? `, ending at ${endsAt}` : ''}. To retrieve the omitted samples, re-call with start set to ${resumeFrom ?? 'one step past that instant'}${resumeStop} — Horizons includes the start instant in its output, so resuming at the last row returned repeats it — or split the requested range into smaller adjacent spans; keep the same step either way and repeat until truncated is false. Widening the step is not equivalent — it discards samples the original range asked for.`,
      );
    }
    if (result.dropped > 0) {
      caveats.push(
        `Dropped ${result.dropped} of the rows Horizons returned — no usable time, position, or distance — so this series is shorter than the requested step count and has a gap where each dropped row would have been.`,
      );
    }
    ctx.enrich({
      truncated,
      shown: points.length,
      cap: limit,
      ...(result.dropped > 0 ? { dropped: result.dropped } : {}),
    });
    if (caveats.length > 0) ctx.enrich.notice(caveats.join(' '));

    const out: EphemerisOutputType = {
      designation: input.designation,
      ...(result.targetName ? { target_name: result.targetName } : {}),
      points: points.map((p) => {
        const row: EphemerisOutputType['points'][number] = {
          time_utc: p.timeUtc,
          ra_hours: p.raHours,
          dec_degrees: p.decDegrees,
          distance_au: p.distanceAu,
          magnitude: p.magnitude,
          constellation: p.constellation,
          sun_elongation_degrees: p.sunElongationDegrees,
          visibility: p.visibility,
          moon_separation_degrees: p.moonSeparationDegrees,
          moon_illuminated_fraction: p.moonIlluminatedFraction,
        };
        if (zone) row.time_local = ephemeris.formatLocal(new Date(p.timeUtc), zone, 'milliseconds');
        if (p.skyCondition !== undefined) row.sky_condition = p.skyCondition;
        if (p.moonAboveHorizon !== undefined) row.moon_above_horizon = p.moonAboveHorizon;
        if (p.altitudeDegrees !== undefined) row.altitude_degrees = p.altitudeDegrees;
        if (p.azimuthDegrees !== undefined) row.azimuth_degrees = p.azimuthDegrees;
        return row;
      }),
    };
    return out;
  },

  format: (r) => {
    const lines: string[] = [];
    const target = r.target_name
      ? ` (Horizons target: ${escapeMarkdownInline(r.target_name)})`
      : '';
    const count = r.points.length === 1 ? '1 point' : `${r.points.length} points`;
    // The frame applies to every row, so the header states it once.
    lines.push(
      `## ${escapeMarkdownInline(r.designation)}${target} — ${count} · RA/Dec astrometric ICRF (J2000)`,
    );
    for (const p of r.points) {
      const altAz =
        p.altitude_degrees === undefined
          ? ''
          : `, alt ${num(p.altitude_degrees, 1, '°')}, az ${p.azimuth_degrees === undefined ? 'n/a' : num(p.azimuth_degrees, 1, '°')}`;
      const elongation =
        p.sun_elongation_degrees === null ? 'n/a' : num(p.sun_elongation_degrees, 1, '°');
      const side = p.visibility === null ? '' : ` ${p.visibility}`;
      const local = p.time_local ? ` (${p.time_local})` : '';
      const separation =
        p.moon_separation_degrees === null ? 'n/a' : num(p.moon_separation_degrees, 1, '°');
      const illuminated =
        p.moon_illuminated_fraction === null ? 'n/a' : pct(p.moon_illuminated_fraction, 1);
      const sky = p.sky_condition === undefined ? '' : `, sky ${p.sky_condition ?? 'n/a'}`;
      const moon =
        p.moon_above_horizon === undefined
          ? ''
          : `, Moon ${p.moon_above_horizon === null ? 'n/a' : p.moon_above_horizon ? 'up' : 'down'}`;
      lines.push(
        `- ${p.time_utc}${local}: RA ${num(p.ra_hours, 4, ' h')}, Dec ${num(p.dec_degrees, 4, '°')}, ${sig(p.distance_au, 6, ' AU')}, mag ${p.magnitude === null ? 'n/a' : num(p.magnitude, 1)}, ${p.constellation.name} (${p.constellation.abbreviation}), elong ${elongation}${side}${altAz}, Moon separation ${separation}, illuminated ${illuminated}${sky}${moon}`,
      );
    }
    return [{ type: 'text', text: lines.join('\n') }];
  },
});
