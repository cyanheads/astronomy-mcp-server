/**
 * @fileoverview astronomy_list_visible — rank naked-eye bodies and optional catalog
 *   stars that meet an altitude filter. Report visibility notes and sky conditions.
 * @module mcp-server/tools/definitions/list-visible.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { getServerConfig } from '@/config/server-config.js';
import { num, pct, sig } from '@/mcp-server/tools/format-numbers.js';
import { invalidElevation, timezoneInput } from '@/mcp-server/tools/observer-inputs.js';
import { getEphemerisService } from '@/services/ephemeris/ephemeris-service.js';
import { isModeledElevation } from '@/services/ephemeris/observer-elevation.js';
import { SkyPositionOutput } from './get-sky-position.tool.js';

/**
 * The per-body element reuses the single-position shape, minus the body card. The card is
 * static reference data, identical on every call and already addressable per body through
 * `astronomy://body/{body}` and `astronomy_get_sky_position` — repeating it down a list of
 * dozens of bodies would bloat the one surface that is read at a glance, for a value that
 * never varies with the observation.
 */
const VisibleBodySchema = SkyPositionOutput.omit({ body_metadata: true })
  .extend({
    equatorial: SkyPositionOutput.shape.equatorial
      .extend({
        distance_au: z.number().describe('Distance from the observer in astronomical units.'),
      })
      .describe('Apparent topocentric equatorial coordinates of date and observer distance.'),
    rank: z
      .number()
      .describe(
        '1-based rank. Above-horizon bodies come first. Each group is sorted by magnitude, with higher altitude breaking ties.',
      ),
    visibility_note: z
      .string()
      .describe(
        'One-line visibility note. A body at or below the horizon is marked not visible. Above the horizon, the note flags daylight, glare within 15° of the Sun, or civil twilight when applicable. The Moon and negative-magnitude Venus are exempt from daylight and twilight caveats. The Sun is exempt from sky-condition and glare caveats.',
      ),
  })
  .describe(
    'A sky position that meets the altitude filter, with its rank and a plain-language visibility note.',
  );

export const ListVisibleOutput = z.object({
  sky_condition: z
    .enum(['daylight', 'civil_twilight', 'nautical_twilight', 'astronomical_twilight', 'dark'])
    .describe(
      "Sky condition derived from the Sun's altitude — the gate for whether faint objects are observable.",
    ),
  sun_altitude_degrees: z
    .number()
    .describe("The Sun's altitude in degrees that produced the sky condition."),
  total_count: z.number().describe('Number of bodies meeting the minimum-altitude filter.'),
  bodies: z
    .array(VisibleBodySchema)
    .describe(
      'Bodies and optional stars meeting the altitude filter. Above-horizon bodies rank first, then each group is ordered by magnitude and altitude.',
    ),
});

export type ListVisibleOutputType = z.infer<typeof ListVisibleOutput>;

export const listVisibleTool = tool('astronomy_list_visible', {
  title: 'astronomy-mcp-server: list visible bodies',
  description:
    'List naked-eye solar-system bodies and optional catalog stars for an observer location and instant. Returns altitude, azimuth, angular distances from the Sun and Moon, and a visibility note for each body meeting min_altitude. Above-horizon bodies rank first. Within each group, brighter bodies rank first, with higher altitude breaking ties. Notes flag horizon obstruction, daylight, civil twilight, or glare where applicable. The Sun’s altitude determines the returned sky condition. For tonight, use astronomy_get_rise_set on the Sun and pass an instant after astronomical dusk. Default elevation is 0 m. Resolve coordinates upstream and pass an IANA timezone for observer-local times.',
  annotations: { readOnlyHint: true, openWorldHint: false, idempotentHint: true },
  input: z.object({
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
        'Observer elevation in meters above sea level. Use -500 through 100000. Default 0.',
      ),
    time: z
      .string()
      .optional()
      .describe(
        'Evaluation instant as an ISO 8601 UTC string, e.g. "2024-08-12T05:00:00Z". Defaults to now. A single instant, not a window. A value with no zone designator is read as UTC, not the local zone of the server process.',
      ),
    timezone: timezoneInput,
    min_altitude: z
      .number()
      .min(-90)
      .max(90)
      .default(0)
      .describe(
        'Inclusive minimum altitude in degrees. Default 0. Use a positive value such as 5 to require clearance or a negative value to include below-horizon bodies.',
      ),
    include_stars: z
      .boolean()
      .default(false)
      .describe('Include the bundled bright stars alongside planets. Default false.'),
  }),
  output: ListVisibleOutput,
  errors: [
    invalidElevation,
    {
      reason: 'invalid_time',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'The `time` value is not a parseable ISO 8601 instant, or names a calendar date that does not exist (e.g. 2026-02-30).',
      // Verbatim the hint EphemerisService.resolveTime() throws with, so the contract
      // documents the same next move the client is handed on the wire.
      recovery:
        'Pass the timestamp as an ISO 8601 UTC instant with a real calendar date, e.g. 2024-01-01T00:00:00Z, then retry.',
      thrownBy: 'service',
    },
    {
      reason: 'time_out_of_range',
      code: JsonRpcErrorCode.InvalidParams,
      when: "The requested instant is outside the engine's high-accuracy span (≈1900–2100).",
      // resolveTime() throws this reason with no hint, so this string is the wire hint.
      recovery: 'Use a date between 1900 and 2100 and retry.',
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
  ],

  handler(input, ctx) {
    const svc = getEphemerisService();
    if (!isModeledElevation(input.elevation)) throw ctx.fail('invalid_elevation');
    const timezone = svc.resolveTimezone(input.timezone || getServerConfig().defaultTimezone);
    const date = svc.resolveTime(input.time);
    const observer = {
      latitude: input.latitude,
      longitude: input.longitude,
      elevation: input.elevation,
    };

    const result = svc.listVisible(observer, date, {
      minAltitude: input.min_altitude,
      includeStars: input.include_stars,
      ...(timezone ? { timezone } : {}),
    });

    ctx.log.info('Listed visible bodies', {
      count: result.bodies.length,
      skyCondition: result.skyCondition,
    });

    const out: ListVisibleOutputType = {
      sky_condition: result.skyCondition,
      sun_altitude_degrees: result.sunAltitudeDegrees,
      total_count: result.bodies.length,
      bodies: result.bodies.map((b) => ({
        body: b.body,
        time_utc: b.timeUtc,
        ...(b.timeLocal ? { time_local: b.timeLocal } : {}),
        equatorial: {
          ra_hours: b.equatorial.raHours,
          dec_degrees: b.equatorial.decDegrees,
          distance_au: b.equatorial.distanceAu,
        },
        horizontal: {
          altitude_degrees: b.horizontal.altitudeDegrees,
          azimuth_degrees: b.horizontal.azimuthDegrees,
          above_horizon: b.horizontal.aboveHorizon,
        },
        ecliptic: {
          longitude_degrees: b.ecliptic.longitudeDegrees,
          latitude_degrees: b.ecliptic.latitudeDegrees,
        },
        magnitude: b.magnitude,
        angular_diameter_arcsec: b.angularDiameterArcsec,
        phase_angle_degrees: b.phaseAngleDegrees,
        illuminated_fraction: b.illuminatedFraction,
        ...(b.moonSeparationDegrees !== undefined
          ? { moon_separation_degrees: b.moonSeparationDegrees }
          : {}),
        sun_elongation_degrees: b.sunElongationDegrees,
        constellation: b.constellation,
        rank: b.rank,
        visibility_note: b.visibilityNote,
      })),
    };
    return out;
  },

  /**
   * The scan surface, so the display precision is the coarsest of any tool on this
   * server — one decimal on an angle, read at a glance down a list of dozens of
   * bodies. Behind each rounded display sits the exact value in brackets, so a
   * `content[]`-only client recovers from this result what a `structuredContent`
   * client reads, instead of a second `astronomy_get_sky_position` call per body.
   * That runs a full sky sweep about 1.5x longer than the bare line.
   */
  format: (r) => {
    const bodyNoun = r.total_count === 1 ? 'body' : 'bodies';
    const lines: string[] = [
      `Sky: ${r.sky_condition} (Sun ${num(r.sun_altitude_degrees, 1, '°')}) — ${r.total_count} ${bodyNoun} returned`,
    ];
    if (r.bodies.length === 0) {
      lines.push('No bodies meet the minimum-altitude filter at this instant.');
    }
    /** Round to `digits` with an optional unit suffix; null reads as "n/a", untailed. */
    const orNa = (v: number | null, digits: number, suffix = '') =>
      v === null ? 'n/a' : num(v, digits, suffix);
    for (const b of r.bodies) {
      // The visibility_note is the human headline; the supporting coordinates
      // follow on one compact, rounded line.
      lines.push(`## ${b.rank}. ${b.body} — ${b.visibility_note}`);
      lines.push(
        [
          `alt ${num(b.horizontal.altitude_degrees, 1, '°')} az ${num(b.horizontal.azimuth_degrees, 1, '°')} (${b.horizontal.altitude_degrees === 0 ? 'at' : b.horizontal.above_horizon ? 'above' : 'below'} horizon)`,
          `RA ${num(b.equatorial.ra_hours, 2, 'h')} Dec ${num(b.equatorial.dec_degrees, 1, '°')}`,
          // Significant figures, not fixed decimals — `toFixed(3)` rendered the Moon
          // as "0.003 AU", 13% high.
          sig(b.equatorial.distance_au, 4, ' AU'),
          `mag ${orNa(b.magnitude, 1)}`,
          `⌀ ${orNa(b.angular_diameter_arcsec, 1, '″')}`,
          `phase ${orNa(b.phase_angle_degrees, 1, '°')}`,
          `illum ${b.illuminated_fraction === null ? 'n/a' : pct(b.illuminated_fraction, 0)}`,
          `elong ${num(b.sun_elongation_degrees, 1, '°')}`,
          ...(b.moon_separation_degrees !== undefined
            ? [`Moon separation ${num(b.moon_separation_degrees, 1, '°')}`]
            : []),
          `ecl lon ${num(b.ecliptic.longitude_degrees, 1, '°')} lat ${num(b.ecliptic.latitude_degrees, 1, '°')}`,
          `${b.constellation.name} (${b.constellation.abbreviation})`,
          `${b.time_utc}${b.time_local ? ` (local ${b.time_local})` : ''}`,
        ].join(' · '),
      );
    }
    return [{ type: 'text', text: lines.join('\n') }];
  },
});
