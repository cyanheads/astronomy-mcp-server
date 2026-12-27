/**
 * @fileoverview astronomy_get_rise_set — rise, set, and culmination times for a
 *   solar-system body, catalog star or fixed direction at a location, plus the Sun's three
 *   twilight pairs per cycle and for the night under way at the start. Handles
 *   circumpolar / never-rises cases as null fields with an explanatory note. Serves at
 *   most `RISE_SET_PER_CALL` cycles per call and names the exact `start` and `count` that
 *   continue a longer request, while that start lies inside the supported span.
 * @module mcp-server/tools/definitions/get-rise-set.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { getServerConfig } from '@/config/server-config.js';
import { num, pct } from '@/mcp-server/tools/format-numbers.js';
import { timezoneInput } from '@/mcp-server/tools/observer-inputs.js';
import { positionTargetErrors, positionTargetInputs } from '@/mcp-server/tools/position-target.js';
import { getEphemerisService, SUPPORTED_SPAN } from '@/services/ephemeris/ephemeris-service.js';
import type { TwilightPair, TwilightSet } from '@/services/ephemeris/types.js';

/** Cycles computed per call; a larger `count` is served this many with a resume notice. */
const RISE_SET_PER_CALL = 31;

/** Largest `count` accepted — a year of daily cycles. Past it the schema rejects. */
const RISE_SET_COUNT_CEILING = 366;

/** Map the service's camelCase twilight pair to the snake_case wire shape. */
function toTwilightPair(p: TwilightPair): z.infer<typeof TwilightPairSchema> {
  return {
    dawn_utc: p.dawnUtc,
    dusk_utc: p.duskUtc,
    ...(p.dawnLocal !== undefined ? { dawn_local: p.dawnLocal } : {}),
    ...(p.duskLocal !== undefined ? { dusk_local: p.duskLocal } : {}),
  };
}

/** Map all three depths of a twilight set to the wire shape. */
function toTwilightSet(t: TwilightSet): z.infer<typeof TwilightSetSchema> {
  return {
    civil: toTwilightPair(t.civil),
    nautical: toTwilightPair(t.nautical),
    astronomical: toTwilightPair(t.astronomical),
  };
}

const TwilightPairSchema = z.object({
  dawn_utc: z
    .string()
    .nullable()
    .describe(
      "Dawn (Sun ascending through the depth) in ISO 8601 UTC, or null when that crossing does not occur during the night. In a cycle, this is the morning after that cycle's set, or after its culmination when it has no set — a day later than the cycle's rise, not the dawn before it.",
    ),
  dusk_utc: z
    .string()
    .nullable()
    .describe(
      "Dusk (Sun descending through the depth) in ISO 8601 UTC, or null when that crossing does not occur during the night. In a cycle, this is the evening of that cycle's set, or after its culmination when it has no set.",
    ),
  dawn_local: z
    .string()
    .nullable()
    .optional()
    .describe(
      'Dawn in observer-local time — the morning that ends the night — present only when an explicit or configured timezone applies.',
    ),
  dusk_local: z
    .string()
    .nullable()
    .optional()
    .describe(
      'Dusk in observer-local time — the evening that begins the night — present only when an explicit or configured timezone applies.',
    ),
});

const TwilightSetSchema = z.object({
  civil: TwilightPairSchema.describe('Civil twilight (Sun at −6°): dusk and the following dawn.'),
  nautical: TwilightPairSchema.describe(
    'Nautical twilight (Sun at −12°): dusk and the following dawn.',
  ),
  astronomical: TwilightPairSchema.describe(
    'Astronomical twilight (Sun at −18°): dusk and the following dawn, bounding the dark-sky window.',
  ),
});

export const RiseSetOutput = z.object({
  body: z
    .string()
    .describe(
      'The body these rise/set cycles are for: the requested `body`, a fixed J2000 coordinate label, or the catalog name a `star` resolved to (e.g. "Sirius" for "α CMa").',
    ),
  events: z
    .array(
      z
        .object({
          rise_utc: z
            .string()
            .nullable()
            .describe(
              'Rise time in ISO 8601 UTC, or null when the body does not rise in this cycle — because it is circumpolar, or because it was already above the horizon when the cycle opened (at the search start, or after a day it never set on), so its rise precedes the cycle. The accompanying note says which.',
            ),
          set_utc: z
            .string()
            .nullable()
            .describe(
              'Set time in ISO 8601 UTC, or null when the body does not set in this cycle.',
            ),
          transit_utc: z
            .string()
            .nullable()
            .describe(
              'Culmination (highest point) time in ISO 8601 UTC, or null when it falls outside this cycle — before its rise, after its set, or before the search start.',
            ),
          transit_altitude_degrees: z
            .number()
            .nullable()
            .describe('Maximum altitude in degrees at culmination, or null when not found.'),
          transit_magnitude: z
            .number()
            .nullable()
            .optional()
            .describe(
              'Apparent visual magnitude of a planet, Pluto or the Moon at transit. Null without a transit.',
            ),
          transit_angular_diameter_arcsec: z
            .number()
            .nullable()
            .optional()
            .describe(
              'Apparent disc diameter in arcseconds at transit for planets, Pluto and the Moon. Equatorial for planets, excluding rings. Null without a transit.',
            ),
          transit_moon_separation_degrees: z
            .number()
            .nullable()
            .optional()
            .describe(
              'Topocentric angular separation from the Moon in degrees at transit, before refraction. Absent for the Sun and Moon. Null without a transit.',
            ),
          transit_moon_illuminated_fraction: z
            .number()
            .nullable()
            .optional()
            .describe(
              'Lit fraction of the Moon from 0 to 1 at transit. Absent for the Sun. Null without a transit.',
            ),
          rise_local: z
            .string()
            .optional()
            .describe(
              'Rise time in observer-local time, present only when an explicit or configured timezone applies.',
            ),
          set_local: z
            .string()
            .optional()
            .describe(
              'Set time in observer-local time, present only when an explicit or configured timezone applies.',
            ),
          transit_local: z
            .string()
            .optional()
            .describe(
              'Culmination time in observer-local time, present only when an explicit or configured timezone applies.',
            ),
          twilight: TwilightSetSchema.optional().describe(
            "The three twilight pairs, present only when body is \"sun\". Each pair spans one night: dusk is the evening of this cycle's set — or, in a cycle with no set, the evening after its culmination — and dawn is the following morning, so a cycle's dawn falls a day after its rise. Each is searched only up to the start of the next cycle's day (its sunrise, or its culmination when it has no rise), so an absent crossing is null. A first cycle with no rise, set, or transit is the rest of the day the search started in, inside or at the edge of a polar night; its pairs can include times before `start` that have passed. The dawn before a given sunrise is in the previous cycle's pair; when the first cycle's day begins after `start`, its preceding night is in `night_in_progress`, including polar nights without a sunset.",
          ),
          note: z
            .string()
            .optional()
            .describe(
              'Explanatory note when a rise or set is absent (e.g. "Circumpolar — never sets at this latitude/date.").',
            ),
        })
        .describe('One rise/set/transit cycle, with twilight when the body is the Sun.'),
    )
    .describe('One entry per rise/set/transit cycle, searching forward from the start time.'),
  night_in_progress: TwilightSetSchema.optional().describe(
    "The night under way at `start`, present only for the Sun when it is below the horizon and the first cycle's day begins after `start`. Each pair is bounded from the previous culmination, or a sunset after it, to the first day's sunrise or culmination. This includes polar nights without a sunset and excludes stale sunsets before an intervening polar day. Times earlier than `start` are included and have already passed; an absent crossing is null. Absent when the first cycle already carries that night, including a rest-of-dark-day cycle. A continuation may repeat here the night the previous call's last cycle carried; its `events` do not repeat. Not one of `events` and not counted by `count`.",
  ),
});

export type RiseSetOutputType = z.infer<typeof RiseSetOutput>;

export const getRiseSetTool = tool('astronomy_get_rise_set', {
  title: 'astronomy-mcp-server: get rise/set times',
  description:
    "Compute rise, set, and culmination (transit) times and maximum transit altitude for a solar-system body, named bright star or fixed J2000 direction (ra_hours and dec_degrees) at an observer location. Includes magnitude, disc size, Moon separation and lunar illumination at transit where applicable. Searches forward from `start` (default now) for `count` daily cycles (default 1), including days without crossings. For the Sun, each cycle carries civil −6°, nautical −12°, and astronomical −18° twilight: dusk after its set or culmination, then dawn before the next day begins. A crossing absent from that night is null. When the Sun is down and the first cycle's day begins after `start`, `night_in_progress` carries the preceding night, including polar nights without a sunset and times before `start` that have passed. A first cycle beginning after the culmination of a dark day instead carries that night itself, with rise, set, and transit null. When a body is already up, the partial first cycle has null rise and the imminent set; no set precedes its own rise. Circumpolar and never-rises cycles have null crossings and explanatory notes. At most 31 cycles are served per call; a count up to 366 returns the first 31 with a notice naming the exact `start` and `count` for the rest, or saying no continuation exists past 2100. A continuation may repeat the preceding night in `night_in_progress`, while cycles continue without overlap. Supply `star` (e.g. Sirius, Polaris) instead of `body` to target a catalog star; `body` is ignored when `star` is set. Default elevation is 0 m; pass an IANA `timezone` for local output. Resolve coordinates upstream; this server does not geocode.",
  annotations: { readOnlyHint: true, openWorldHint: false, idempotentHint: true },
  input: z.object({
    ...positionTargetInputs,
    latitude: z
      .number()
      .min(-90)
      .max(90)
      .describe('Observer latitude in decimal degrees, north positive.'),
    longitude: z
      .number()
      .min(-180)
      .max(180)
      .describe('Observer longitude in decimal degrees, east positive.'),
    elevation: z
      .number()
      .default(0)
      .describe(
        'Observer elevation in meters above sea level. Default 0. Sets the observer position and, with height_above_horizon, the reference terrain elevation used for refraction.',
      ),
    height_above_horizon: z
      .number()
      .min(0)
      .default(0)
      .describe(
        'Height in meters above the reference terrain or sea. Default 0 for a level horizon. Positive values model horizon dip without local obstructions. The reference terrain elevation is elevation minus this height and must be between -500 and 100,000 m. This height does not change the geometric angles used for twilight.',
      ),
    start: z
      .string()
      .optional()
      .describe(
        'Search start as an ISO 8601 UTC string, e.g. "2024-06-21T00:00:00Z". Defaults to now. A value with no zone designator is read as UTC, not the local zone of the server process.',
      ),
    count: z
      .number()
      .int()
      .min(1)
      .max(RISE_SET_COUNT_CEILING)
      .default(1)
      .describe(
        `Number of forward rise/set cycles to return. Default 1. At most ${RISE_SET_PER_CALL} are computed per call. For a larger count up to ${RISE_SET_COUNT_CEILING}, a notice gives the next start and count or explains that the search reached the end of 2100.`,
      ),
    timezone: timezoneInput,
  }),
  output: RiseSetOutput,
  enrichment: {
    totalCount: z.number().describe('Number of rise/set cycles returned.'),
    truncated: z
      .boolean()
      .optional()
      .describe('True when `count` exceeded the per-call cap and only the first cycles came back.'),
    shown: z.number().optional().describe('Number of cycles returned when the cap applied.'),
    cap: z.number().optional().describe('The per-call cycle cap that was applied.'),
    notice: z
      .string()
      .optional()
      .describe(
        'How to retrieve the cycles the per-call cap held back: the exact `start` and `count` to re-call with, or — when the next cycle starts after 2100, the end of the supported span — that no call can continue the series. Absent when every requested cycle came back.',
      ),
  },
  errors: [
    {
      reason: 'invalid_time',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'The `start` value is not a parseable ISO 8601 instant, or names a calendar date that does not exist (e.g. 2026-02-30).',
      // Verbatim the hint EphemerisService.resolveTime() throws with, so the contract
      // documents the same next move the client is handed on the wire.
      recovery:
        'Pass the timestamp as an ISO 8601 UTC instant with a real calendar date, e.g. 2024-01-01T00:00:00Z, then retry.',
      thrownBy: 'service',
    },
    {
      reason: 'time_out_of_range',
      code: JsonRpcErrorCode.InvalidParams,
      when: "The requested start instant is outside the engine's high-accuracy span (≈1900–2100).",
      // resolveTime() throws this reason with no hint, so this string is the wire hint.
      recovery: 'Use a start date between 1900 and 2100 and retry.',
      thrownBy: 'service',
    },
    {
      reason: 'invalid_timezone',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'The `timezone` value is not an IANA zone this runtime knows.',
      // Verbatim the hint EphemerisService.resolveTimezone() throws with.
      recovery: 'Pass a valid IANA timezone like America/Los_Angeles or UTC.',
      thrownBy: 'service',
    },
    {
      reason: 'star_not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'The `star` name is not present in the bundled bright-star catalog. The error lists every catalog star, in the message and as `catalog_stars`.',
      // Verbatim the hint EphemerisService.lookupStar() throws with.
      recovery:
        'Pick a star from the catalog this error lists, by common name or Bayer designation (e.g. "Sirius", "Alpha CMa", "α Canis Majoris"). A star outside the catalog cannot be located.',
      thrownBy: 'service',
    },
    {
      reason: 'invalid_horizon',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'The reference terrain is outside the modeled elevation range or the elevations do not produce a finite refracted horizon dip.',
      recovery:
        'Use meters for elevation and height_above_horizon. Set the height to the nonnegative difference between observer and terrain elevations, keep terrain between -500 and 100,000 m, and lower extreme observer elevations.',
      thrownBy: 'service',
    },
    ...positionTargetErrors,
  ],

  handler(input, ctx) {
    const svc = getEphemerisService();
    const timezone = svc.resolveTimezone(input.timezone || getServerConfig().defaultTimezone);
    const start = svc.resolveTime(input.start);
    const observer = {
      latitude: input.latitude,
      longitude: input.longitude,
      elevation: input.elevation,
      heightAboveHorizon: input.height_above_horizon,
    };

    const target = svc.resolveTarget(input);
    if (!target) throw ctx.fail('body_required');

    const served = Math.min(input.count, RISE_SET_PER_CALL);
    const { body, events, nightInProgress, resumeAt } = svc.riseSetSearch(
      target,
      observer,
      start,
      served,
      timezone,
    );
    ctx.log.info('Computed rise/set', { body, cycles: events.length });
    ctx.enrich.total(events.length);
    if (input.count > served) {
      /**
       * `resumeAt` is where the cycle loop itself would continue, so a call from there
       * returns the next cycles exactly — none repeated, none skipped. The loop computes
       * cycles past 2100 but `start` must lie inside the span, so a resume instant past it
       * names no call: that one would fail time_out_of_range.
       */
      const returned = `Returned ${events.length} of the ${input.count} requested cycles (${RISE_SET_PER_CALL} per call).`;
      const sameHeight =
        input.height_above_horizon > 0
          ? ` Keep height_above_horizon ${input.height_above_horizon}.`
          : '';
      ctx.enrich.truncated({
        shown: events.length,
        cap: RISE_SET_PER_CALL,
        guidance:
          resumeAt.getUTCFullYear() > SUPPORTED_SPAN.lastYear
            ? `${returned} The next cycle starts past the end of the supported span (${SUPPORTED_SPAN.lastYear}), so no call can continue the series.`
            : `${returned}${sameHeight} Re-call with start ${resumeAt.toISOString()} and count ${input.count - events.length} for the rest.`,
      });
    }

    const out: RiseSetOutputType = {
      body,
      events: events.map((e) => ({
        rise_utc: e.riseUtc,
        set_utc: e.setUtc,
        transit_utc: e.transitUtc,
        transit_altitude_degrees: e.transitAltitudeDegrees,
        ...(e.transitMagnitude !== undefined ? { transit_magnitude: e.transitMagnitude } : {}),
        ...(e.transitAngularDiameterArcsec !== undefined
          ? { transit_angular_diameter_arcsec: e.transitAngularDiameterArcsec }
          : {}),
        ...(e.transitMoonSeparationDegrees !== undefined
          ? { transit_moon_separation_degrees: e.transitMoonSeparationDegrees }
          : {}),
        ...(e.transitMoonIlluminatedFraction !== undefined
          ? { transit_moon_illuminated_fraction: e.transitMoonIlluminatedFraction }
          : {}),
        ...(e.riseLocal ? { rise_local: e.riseLocal } : {}),
        ...(e.setLocal ? { set_local: e.setLocal } : {}),
        ...(e.transitLocal ? { transit_local: e.transitLocal } : {}),
        ...(e.twilight ? { twilight: toTwilightSet(e.twilight) } : {}),
        ...(e.note ? { note: e.note } : {}),
      })),
      ...(nightInProgress ? { night_in_progress: toTwilightSet(nightInProgress) } : {}),
    };
    return out;
  },

  format: (r) => {
    const count = r.events.length;
    const lines: string[] = [`## ${r.body} — ${count} rise/set cycle${count === 1 ? '' : 's'}`];
    const stamp = (utc: string | null, local?: string) =>
      `${utc ?? 'none'}${local ? ` (local ${local})` : ''}`;
    const twilightLines = (t: z.infer<typeof TwilightSetSchema>) => {
      const fmt = (label: string, p: z.infer<typeof TwilightPairSchema>) => {
        let line = `   ${label}: dawn ${p.dawn_utc ?? 'none'}, dusk ${p.dusk_utc ?? 'none'}`;
        if (p.dawn_local) line += `, dawn local ${p.dawn_local}`;
        if (p.dusk_local) line += `, dusk local ${p.dusk_local}`;
        return line;
      };
      return [
        fmt('Civil twilight', t.civil),
        fmt('Nautical twilight', t.nautical),
        fmt('Astronomical twilight', t.astronomical),
      ];
    };
    if (r.night_in_progress) {
      lines.push(
        'Night in progress (under way at the search start; times before the start have already passed):',
        ...twilightLines(r.night_in_progress),
      );
    }
    r.events.forEach((e, i) => {
      const alt =
        e.transit_altitude_degrees === null
          ? ''
          : `, max alt ${num(e.transit_altitude_degrees, 1, '°')}`;
      const parts = [
        `${i + 1}. Rise ${stamp(e.rise_utc, e.rise_local)} · Set ${stamp(e.set_utc, e.set_local)} · Transit ${stamp(e.transit_utc, e.transit_local)}${alt}`,
      ];
      if (e.transit_magnitude !== undefined)
        parts.push(
          `mag ${e.transit_magnitude === null ? 'unavailable' : num(e.transit_magnitude, 2)}`,
        );
      if (e.transit_angular_diameter_arcsec !== undefined)
        parts.push(
          `diameter ${e.transit_angular_diameter_arcsec === null ? 'unavailable' : num(e.transit_angular_diameter_arcsec, 2, '″')}`,
        );
      if (e.transit_moon_separation_degrees !== undefined)
        parts.push(
          `Moon separation ${e.transit_moon_separation_degrees === null ? 'unavailable' : num(e.transit_moon_separation_degrees, 2, '°')}`,
        );
      if (e.transit_moon_illuminated_fraction !== undefined)
        parts.push(
          `Moon lit ${e.transit_moon_illuminated_fraction === null ? 'unavailable' : pct(e.transit_moon_illuminated_fraction, 1)}`,
        );
      lines.push(parts.join(' · '));
      if (e.note) lines.push(`   ${e.note}`);
      if (e.twilight) lines.push(...twilightLines(e.twilight));
    });
    return [{ type: 'text', text: lines.join('\n') }];
  },
});
