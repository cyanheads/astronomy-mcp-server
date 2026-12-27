/**
 * @fileoverview astronomy_get_moon_phase — illuminated fraction, phase name, age,
 *   phase longitude, and the next four lunar quarters for a given instant.
 * @module mcp-server/tools/definitions/get-moon-phase.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { getServerConfig } from '@/config/server-config.js';
import { num, pct } from '@/mcp-server/tools/format-numbers.js';
import { timezoneInput } from '@/mcp-server/tools/observer-inputs.js';
import { getEphemerisService } from '@/services/ephemeris/ephemeris-service.js';
import { PHASE_WINDOW_DEGREES } from '@/services/ephemeris/moon-phase-name.js';

const QUARTER_LABEL: Record<string, string> = {
  new: 'New Moon',
  first_quarter: 'First Quarter',
  full: 'Full Moon',
  last_quarter: 'Last Quarter',
};

export const MoonPhaseOutput = z.object({
  time_utc: z.string().describe('The instant the phase was computed for, in ISO 8601 UTC.'),
  time_local: z
    .string()
    .optional()
    .describe(
      'The same instant in the observer-local timezone with offset, present only when an explicit or configured timezone applies.',
    ),
  phase_longitude_degrees: z
    .number()
    .describe(
      "The Moon's ecliptic longitude minus the Sun's, in degrees [0,360): 0 = new, 90 = first quarter, 180 = full, 270 = last quarter. Not the Sun–body–observer phase angle astronomy_get_sky_position reports as phase_angle_degrees, which reads 0 at full moon.",
    ),
  illuminated_fraction: z.number().describe('Fraction of the lunar disc illuminated, 0 to 1.'),
  phase_name: z
    .string()
    .describe(
      `New Moon, First Quarter, Full Moon or Last Quarter when phase longitude is within ±${PHASE_WINDOW_DEGREES}° (inclusive) of 0°, 90°, 180° or 270° respectively. Otherwise a waxing or waning crescent or gibbous phase. See next_quarters for exact times.`,
    ),
  age_days: z.number().describe('Synodic age in days since the previous new moon.'),
  next_quarters: z
    .array(
      z
        .object({
          quarter: z
            .enum(['new', 'first_quarter', 'full', 'last_quarter'])
            .describe('Which quarter phase this entry is.'),
          distance_km: z
            .number()
            .describe(
              'Distance from Earth’s center to the Moon’s center at the exact quarter instant, in kilometers.',
            ),
          time_utc: z.string().describe('Time of the quarter phase in ISO 8601 UTC.'),
          time_local: z
            .string()
            .optional()
            .describe(
              'Time of the quarter phase in the observer-local timezone, present only when an explicit or configured timezone applies.',
            ),
        })
        .describe('A single lunar quarter phase with its timestamp and geocentric distance.'),
    )
    .describe('The next four lunar quarter phases (new/first/full/last) in chronological order.'),
});

export type MoonPhaseOutputType = z.infer<typeof MoonPhaseOutput>;

export const getMoonPhaseTool = tool('astronomy_get_moon_phase', {
  title: 'astronomy-mcp-server: get moon phase',
  description:
    'Report the Moon phase for an instant: illuminated fraction, phase name, synodic age in days since the new moon, phase longitude (the Moon–Sun ecliptic-longitude difference, 180° at full), and the next four quarter phases (new, first quarter, full, last quarter) with timestamps and geocentric distances in kilometers. Answers "what is the moon phase tonight" and "when is the next full moon" in one call without iteration. The time defaults to now; pass an IANA `timezone` to also receive observer-local timestamps. The phase is geocentric — no observer location is needed.',
  annotations: { readOnlyHint: true, openWorldHint: false, idempotentHint: true },
  input: z.object({
    time: z
      .string()
      .optional()
      .describe(
        'Instant to evaluate as an ISO 8601 UTC string, e.g. "2024-12-15T00:00:00Z". Defaults to now. A value with no zone designator is read as UTC, not the local zone of the server process.',
      ),
    timezone: timezoneInput,
  }),
  output: MoonPhaseOutput,
  errors: [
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
    const timezone = svc.resolveTimezone(input.timezone || getServerConfig().defaultTimezone);
    const date = svc.resolveTime(input.time);
    const phase = svc.moonPhase(date, timezone);

    ctx.log.info('Computed moon phase', {
      phaseName: phase.phaseName,
      illuminated: phase.illuminatedFraction,
    });
    const out: MoonPhaseOutputType = {
      time_utc: phase.timeUtc,
      ...(phase.timeLocal ? { time_local: phase.timeLocal } : {}),
      phase_longitude_degrees: phase.phaseLongitudeDegrees,
      illuminated_fraction: phase.illuminatedFraction,
      phase_name: phase.phaseName,
      age_days: phase.ageDays,
      next_quarters: phase.nextQuarters.map((q) => ({
        quarter: q.quarter,
        distance_km: q.distanceKm,
        time_utc: q.timeUtc,
        ...(q.timeLocal ? { time_local: q.timeLocal } : {}),
      })),
    };
    return out;
  },

  format: (r) => {
    const lines: string[] = [];
    lines.push(`## Moon — ${r.phase_name}`);
    lines.push(`**Time (UTC):** ${r.time_utc}`);
    if (r.time_local) lines.push(`**Time (local):** ${r.time_local}`);
    lines.push(`**Illuminated:** ${pct(r.illuminated_fraction, 1)}`);
    lines.push(`**Phase longitude:** ${num(r.phase_longitude_degrees, 1, '°')}`);
    lines.push(`**Age:** ${num(r.age_days, 1, ' days')} since new moon`);
    lines.push('**Next quarters:**');
    for (const q of r.next_quarters) {
      const localPart = q.time_local ? ` (local ${q.time_local})` : '';
      lines.push(
        `- ${QUARTER_LABEL[q.quarter]}: ${q.time_utc}${localPart} — ${num(q.distance_km, 0, ' km')}`,
      );
    }
    return [{ type: 'text', text: lines.join('\n') }];
  },
});
