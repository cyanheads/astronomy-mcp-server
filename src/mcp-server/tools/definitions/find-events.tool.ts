/**
 * @fileoverview astronomy_find_events — consolidated forward search for ten event
 *   classes under one `event` enum. Both eclipse classes take an optional observer:
 *   solar eclipses are global without one and local with one, and lunar eclipses gain
 *   the Moon's altitude and azimuth at each contact. meteor_shower returns the maxima of the nine
 *   major showers in the bundled IMO table, and an observer adds the radiant's and the
 *   Sun's altitude at each. Every other class is geocentric; `body2` turns a conjunction
 *   with the Sun into one of two bodies. Every search stops at the end of the supported
 *   span, with a notice when that cuts a list short, and serves at most `EVENTS_PER_CALL`
 *   events per call with a notice naming the `start` and `count` that continue.
 *   Validation gates fail fast when an event needs a body that was not supplied, when an
 *   observer is half-specified on a class that takes one, or when the body has no such
 *   event.
 * @module mcp-server/tools/definitions/find-events.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { getServerConfig } from '@/config/server-config.js';
import { num, pct, sig } from '@/mcp-server/tools/format-numbers.js';
import { invalidElevation, timezoneInput } from '@/mcp-server/tools/observer-inputs.js';
import { getEphemerisService, SUPPORTED_SPAN } from '@/services/ephemeris/ephemeris-service.js';
import { isModeledElevation } from '@/services/ephemeris/observer-elevation.js';
import {
  EVENT_BODY_NAMES,
  EVENT_NAMES,
  type EventName,
  PAIR_BODY_NAMES,
} from '@/services/ephemeris/types.js';

/** Events computed per call; a larger `count` is served this many with a resume notice. */
const EVENTS_PER_CALL = 20;

/** Largest `count` accepted. Past it the schema rejects. */
const EVENTS_COUNT_CEILING = 200;

/**
 * How far past the last returned event the resume `start` falls for every class but the
 * eclipses. A second is too close for a search that can find the event it starts on
 * again; an hour clears that and stays well under the closest spacing of two consecutive
 * events of one search, about a day and a half.
 */
const RESUME_OFFSET_MS = 3_600_000;

/**
 * The resume offset for both eclipse classes: ten days, the step astronomy-engine's own
 * `Next*Eclipse` takes from one peak to the next search, so a continued series is the one
 * a single search returns. The service includes only peaks at or after the requested start.
 * Consecutive eclipses of one class lie at least 29 days apart, so this offset skips none.
 */
const ECLIPSE_RESUME_OFFSET_MS = 10 * 86_400_000;

const BODY_EVENTS = new Set<EventName>([
  'opposition',
  'conjunction',
  'max_elongation',
  'perigee_apogee',
]);

/** The eclipse classes, which resume ten days on. */
const ECLIPSE_EVENTS = new Set<EventName>(['solar_eclipse', 'lunar_eclipse']);

/**
 * The event classes whose records an observer changes, where a lone coordinate fails
 * `incomplete_observer`. Kept apart from `ECLIPSE_EVENTS`: meteor showers resume an hour
 * on, since the Geminids and Ursids peak eight days apart and a ten-day step skips one.
 */
const OBSERVER_EVENTS = new Set<EventName>([...ECLIPSE_EVENTS, 'meteor_shower']);

export const FindEventsOutput = z.object({
  events: z
    .array(
      z
        .object({
          event: z.enum(EVENT_NAMES).describe('The event class this record belongs to.'),
          time_utc: z
            .string()
            .describe(
              'Time of the event in ISO 8601 UTC: the peak for an eclipse, the maximum for a meteor shower.',
            ),
          time_local: z
            .string()
            .optional()
            .describe(
              'Event time in observer-local time, present only when an explicit or configured timezone applies.',
            ),
          kind: z
            .string()
            .optional()
            .describe(
              'Eclipse classification: "penumbral", "partial", "annular", or "total". Present for eclipses.',
            ),
          obscuration: z
            .number()
            .nullable()
            .optional()
            .describe(
              'Peak fraction of the disc obscured, 0 to 1. Null/absent when undefined for a global partial solar eclipse.',
            ),
          local_visible: z
            .boolean()
            .optional()
            .describe(
              "True when the eclipsed body — the Sun for solar_eclipse, the Moon for lunar_eclipse — is above the observer's horizon at any contact. Present only when latitude/longitude are supplied. A solar result with an observer is always true, because the local search returns only eclipses with the Sun up at first or last contact; contact_altitudes_degrees tells an eclipse at sunrise or sunset from one at midday.",
            ),
          contact_altitudes_degrees: z
            .record(z.string(), z.number().nullable())
            .optional()
            .describe(
              "Apparent altitude in degrees of the eclipsed body (the Sun for solar_eclipse, the Moon for lunar_eclipse) above the observer's horizon at each contact, keyed by bare phase name: partial_begin, total_begin, peak, total_end, partial_end, plus penumbral_begin and penumbral_end for a lunar eclipse. Negative means below the horizon; null marks a phase this eclipse does not reach. Present only when latitude/longitude are supplied.",
            ),
          contact_azimuths_degrees: z
            .record(z.string(), z.number().nullable())
            .optional()
            .describe(
              'Azimuth of the eclipsed body in degrees clockwise from north (east = 90°), including below-horizon contacts. Present only for an observer, with the same phase keys and nulls as contact_altitudes_degrees.',
            ),
          contacts: z
            .record(z.string(), z.string().nullable())
            .optional()
            .describe(
              'Eclipse contact times in ISO 8601 UTC keyed by phase (e.g. partial_begin_utc, peak_utc); a phase that does not occur is null. A global solar eclipse carries peak_utc only.',
            ),
          contacts_local: z
            .record(z.string(), z.string().nullable())
            .optional()
            .describe(
              "The contacts in observer-local time, keyed as in contacts with _local for _utc (e.g. partial_begin_local, peak_local) and null where contacts is null. Each carries whole seconds and the zone's offset at that contact's own instant, so contacts either side of a daylight-saving change carry different offsets. Present only when an explicit or configured timezone applies, exactly when time_local is.",
            ),
          peak_latitude_degrees: z
            .number()
            .optional()
            .describe(
              'Geographic latitude in degrees where a total or annular solar eclipse is greatest. Present for a solar_eclipse searched without an observer; absent for a partial eclipse, whose shadow axis misses Earth.',
            ),
          peak_longitude_degrees: z
            .number()
            .optional()
            .describe(
              'Geographic longitude in degrees where a total or annular solar eclipse is greatest. Present for a solar_eclipse searched without an observer; absent for a partial eclipse.',
            ),
          which: z
            .enum(['march', 'september', 'june', 'december'])
            .optional()
            .describe('Which equinox or solstice. Present for equinox/solstice events.'),
          quarter: z
            .enum(['new', 'first_quarter', 'full', 'last_quarter'])
            .optional()
            .describe('Which lunar quarter. Present for moon_quarter events.'),
          body: z
            .string()
            .optional()
            .describe(
              'The target body — the first of the pair for a two-body conjunction. Present for opposition/conjunction/max_elongation/perigee_apogee.',
            ),
          body2: z
            .string()
            .optional()
            .describe(
              'The second body of a two-body conjunction, as requested. Present only when `body2` was supplied.',
            ),
          separation_degrees: z
            .number()
            .optional()
            .describe(
              "Angular separation in degrees between body and body2 seen from Earth's center at the conjunction instant. Not always their closest approach: two planets can pass closer days or weeks away. Present only for a two-body conjunction.",
            ),
          conjunction_kind: z
            .enum(['inferior', 'superior'])
            .optional()
            .describe(
              'Whether the planet passes between Earth and the Sun (inferior) or behind the Sun (superior). Present only for mercury and venus conjunctions with the Sun, the two bodies that reach both.',
            ),
          elongation_degrees: z
            .number()
            .optional()
            .describe(
              'Greatest-elongation angle in degrees from the Sun. Present for max_elongation.',
            ),
          visibility: z
            .enum(['morning', 'evening'])
            .optional()
            .describe(
              'Whether the apparition is in the morning or evening sky. Present for max_elongation.',
            ),
          apsis_kind: z
            .enum(['perigee', 'apogee', 'perihelion', 'aphelion'])
            .optional()
            .describe('Apsis classification. Present for perigee_apogee events.'),
          distance_km: z
            .number()
            .optional()
            .describe(
              'Center-to-center distance in kilometers at an apsis (perigee_apogee) or from Earth to the Moon at a lunar quarter (moon_quarter).',
            ),
          distance_au: z
            .number()
            .optional()
            .describe(
              'Center-to-center distance in astronomical units at an apsis (perigee_apogee) or from Earth to the Moon at a lunar quarter (moon_quarter).',
            ),
          shower: z
            .string()
            .optional()
            .describe('The meteor shower\'s IMO name, e.g. "Geminids". Present for meteor_shower.'),
          shower_code: z
            .string()
            .optional()
            .describe(
              'The meteor shower\'s IMO three-letter code, e.g. "GEM" — the form the `shower` input takes. Present for meteor_shower.',
            ),
          zhr: z
            .number()
            .optional()
            .describe(
              'Zenithal hourly rate at the maximum, as the calendar lists it: the meteors one observer would see in an hour under a dark, clear sky with the radiant overhead. An observed rate is usually lower. Present for meteor_shower.',
            ),
          zhr_has_plus: z
            .boolean()
            .optional()
            .describe(
              'True when the IMO table appends a plus to the ZHR. This does not guarantee a minimum rate. Present for meteor_shower.',
            ),
          calendar_edition: z
            .number()
            .int()
            .optional()
            .describe(
              'Edition year of the IMO Meteor Shower Calendar supplying this row, independent of the year of the maximum. Present for meteor_shower.',
            ),
          radiant_ra_hours: z
            .number()
            .optional()
            .describe(
              'Right ascension of the meteor shower radiant at maximum in sidereal hours, J2000. Pass with radiant_dec_degrees as ra_hours and dec_degrees to astronomy_get_sky_position or astronomy_get_rise_set for a fixed direction.',
            ),
          radiant_dec_degrees: z
            .number()
            .optional()
            .describe(
              'Declination of the meteor shower radiant at maximum in degrees, J2000. Use as dec_degrees with the matching ra_hours.',
            ),
          activity_start_date: z
            .string()
            .optional()
            .describe(
              'UTC date (YYYY-MM-DD) the shower becomes active before this maximum; it can fall in the previous year, as for the Quadrantids. Present for meteor_shower.',
            ),
          activity_end_date: z
            .string()
            .optional()
            .describe(
              'UTC date (YYYY-MM-DD) the shower stops being active after this maximum. Present for meteor_shower.',
            ),
          moon_illuminated_fraction: z
            .number()
            .optional()
            .describe(
              "The Moon's illuminated fraction at the maximum, 0 to 1. Geocentric: it does not say whether the Moon is above the horizon, which astronomy_get_rise_set for the moon answers across the night. Present for meteor_shower.",
            ),
          radiant_altitude_degrees: z
            .number()
            .optional()
            .describe(
              "Apparent altitude in degrees of the radiant, precessed to the date, above the observer's horizon at the maximum. Negative means below it. Present for meteor_shower when latitude/longitude are supplied.",
            ),
          sun_altitude_degrees: z
            .number()
            .optional()
            .describe(
              "Apparent altitude in degrees of the Sun above the observer's horizon at the maximum; a maximum can fall in daylight. Present for meteor_shower when latitude/longitude are supplied.",
            ),
        })
        .describe(
          'One event occurrence; which detail fields are present depends on the event class.',
        ),
    )
    .describe('The next occurrences of the requested event class, in chronological order.'),
});

export type FindEventsOutputType = z.infer<typeof FindEventsOutput>;

export const findEventsTool = tool('astronomy_find_events', {
  title: 'astronomy-mcp-server: find sky events',
  description:
    "Search forward from a start time for the next occurrences of one sky-event class, selected by the `event` enum: solar_eclipse, lunar_eclipse, equinox, solstice, moon_quarter, opposition, conjunction, max_elongation, perigee_apogee, or meteor_shower. Both eclipse classes and meteor_shower take an optional observer (latitude and longitude together). solar_eclipse without one returns global eclipses — kind, peak time, obscuration, and for a total or annular eclipse the latitude/longitude where it is greatest; with one it returns only eclipses visible from that point, with local contact times, `local_visible`, and the Sun's altitude and azimuth at each contact. lunar_eclipse returns geocentric contact times, the same instants everywhere on Earth; an observer adds `local_visible` and the Moon's altitude and azimuth at each contact. moon_quarter includes the Earth–Moon center-to-center distance. meteor_shower returns the maxima of nine major annual showers from the bundled IMO 2027 Meteor Shower Calendar — ZHR, J2000 radiant, activity dates, and the Moon's geocentric illuminated fraction at each; an observer adds the radiant's and the Sun's altitude at the maximum, which can fall in daylight. The maxima are the calendar's nominal ones, with no outburst predictions. `shower` narrows the search to one shower by IMO code or name. A shower counts when its maximum is at or after start, so one past its maximum but still active needs an earlier start. Every other class is geocentric and ignores a location. The body-relative events (opposition, conjunction, max_elongation, perigee_apogee) require a `body`: opposition applies to the superior planets (mars through pluto), conjunction to any planet, max_elongation to mercury and venus, and perigee_apogee to the moon (perigee/apogee), earth, or a planet (perihelion/aphelion). conjunction with `body` alone is that planet's conjunction with the Sun. Add `body2` for a conjunction of two bodies — the Moon or a planet with another: the instant they share one ecliptic longitude seen from Earth's center, with their `separation_degrees` at that instant. That separation is not always their closest approach, since two planets can pass closer days or weeks away, and listings that time conjunctions by right ascension differ by hours, or by days for slow pairs. Returns the next `count` occurrences (default 1), up to 20 per call: a larger `count`, up to 200, returns the first 20 and a notice naming the exact `start` and `count` that continue the series. Searches stop at the end of 2100, the close of the supported span; when that leaves fewer than `count`, a notice says so. Start defaults to now; pass an IANA `timezone` for observer-local timestamps, eclipse contacts included.",
  annotations: { readOnlyHint: true, openWorldHint: false, idempotentHint: true },
  input: z.object({
    event: z.enum(EVENT_NAMES).describe('Which class of event to search for.'),
    start: z
      .string()
      .optional()
      .describe(
        'Search start as an ISO 8601 UTC string, e.g. "2024-01-01T00:00:00Z". Eclipses and meteor showers are included when their peak is at or after start; earlier eclipse contacts and activity dates may still be returned. Defaults to now. A value with no zone designator is read as UTC, not the local zone of the server process.',
      ),
    count: z
      .number()
      .int()
      .min(1)
      .max(EVENTS_COUNT_CEILING)
      .default(1)
      .describe(
        `Number of forward occurrences to return. Default 1. At most ${EVENTS_PER_CALL} are computed per call. For a larger count up to ${EVENTS_COUNT_CEILING}, a notice gives the next start and count or explains that the search reached the end of 2100.`,
      ),
    body: z
      .enum(EVENT_BODY_NAMES)
      .optional()
      .describe(
        'Target body — required for opposition, conjunction, max_elongation, and perigee_apogee; ignored otherwise. "earth" is accepted only for perigee_apogee, which returns its perihelion and aphelion. With `body2`, the Moon or a planet.',
      ),
    body2: z
      .enum(PAIR_BODY_NAMES)
      .optional()
      .describe(
        'Second body for a conjunction of two bodies: the Moon or a planet, different from `body`. Accepted only with event "conjunction", where it replaces the conjunction of `body` with the Sun by the conjunction of `body` and `body2` in ecliptic longitude seen from Earth\'s center. For the Moon meeting the Sun, search moon_quarter for the new moon.',
      ),
    shower: z
      .string()
      .optional()
      .describe(
        'One meteor shower for event "meteor_shower", by IMO code or name, case-insensitive, with a Greek letter spelled out or written as a symbol: "GEM", "Geminids", "eta Aquariids", or "η-Aquariids". Omit it for all nine showers. Ignored by every other event.',
      ),
    latitude: z
      .number()
      .min(-90)
      .max(90)
      .optional()
      .describe(
        'Observer latitude in decimal degrees, supplied together with longitude. Optional for solar_eclipse, lunar_eclipse, and meteor_shower, where it adds local circumstances; omit both for a global solar search. Ignored by every other event.',
      ),
    longitude: z
      .number()
      .min(-180)
      .max(180)
      .optional()
      .describe(
        'Observer longitude in decimal degrees, supplied together with latitude. Optional for solar_eclipse, lunar_eclipse, and meteor_shower; ignored by every other event.',
      ),
    elevation: z
      .number()
      .default(0)
      .describe(
        'Observer elevation in meters above sea level. For local eclipses and meteor showers use -500 through 100000. Default 0.',
      ),
    timezone: timezoneInput,
  }),
  output: FindEventsOutput,
  enrichment: {
    totalCount: z.number().describe('Number of event occurrences returned.'),
    truncated: z
      .boolean()
      .optional()
      .describe('True when `count` exceeded the per-call cap and only the first events came back.'),
    shown: z.number().optional().describe('Number of events returned when the cap applied.'),
    cap: z.number().optional().describe('The per-call event cap that was applied.'),
    notice: z
      .string()
      .optional()
      .describe(
        'Why the list is shorter than the requested count: either the per-call cap held events back, and the notice names the exact `start` and `count` to re-call with, or the search reached the end of the supported span (2100). Absent when every requested occurrence came back.',
      ),
  },
  errors: [
    invalidElevation,
    {
      reason: 'incomplete_observer',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'A solar_eclipse, lunar_eclipse, or meteor_shower was requested with only one of latitude and longitude.',
      recovery:
        'Supply latitude and longitude together for local circumstances, or omit both to search without an observer.',
    },
    {
      reason: 'shower_not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'The `shower` value names none of the nine showers in the bundled table.',
      // Verbatim the hint EphemerisService throws with where the shower lookup misses.
      recovery:
        'Pick a shower from the table this error lists, by its IMO code or name (e.g. "GEM", "Geminids", "eta Aquariids"). A shower outside the table cannot be searched.',
      thrownBy: 'service',
    },
    {
      reason: 'body_required',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'A body-relative event was requested without a target body.',
      recovery:
        'Add the target body (e.g. "mars" for opposition or "venus" for max_elongation) and retry.',
    },
    {
      reason: 'body_not_supported',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'The body has no such event — opposition for the Sun, Moon, Earth, or an inner planet; conjunction without `body2` for the Sun, Moon, or Earth; max_elongation for anything but mercury or venus; perigee_apogee for the Sun.',
      recovery:
        'Pick a body the event is defined for: a superior planet (mars through pluto) for opposition, any planet for conjunction (or the Moon with a planet as body2), mercury or venus for max_elongation, and the moon, earth, or a planet for perigee_apogee.',
      thrownBy: 'service',
    },
    {
      reason: 'invalid_body_pair',
      code: JsonRpcErrorCode.InvalidParams,
      when: '`body2` was supplied with an event other than conjunction, names the same body as `body`, or is paired with a `body` of sun or earth.',
      // Verbatim the hint EphemerisService throws with where it rejects the pair.
      recovery:
        'body2 applies only to event "conjunction" and pairs two different bodies among the Moon and the planets (mercury through pluto). For a planet\'s conjunction with the Sun, pass the planet as body and omit body2; for the Moon\'s, search moon_quarter for the new moon.',
      thrownBy: 'service',
    },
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
  ],

  handler(input, ctx) {
    const svc = getEphemerisService();
    const timezone = svc.resolveTimezone(input.timezone || getServerConfig().defaultTimezone);
    const start = svc.resolveTime(input.start);

    const hasLatitude = typeof input.latitude === 'number';
    const hasLongitude = typeof input.longitude === 'number';
    const hasObserver = hasLatitude && hasLongitude;
    /**
     * A class an observer changes, given half an observer, would silently answer a different
     * question — the search without one — than the local one the caller reached for. Other
     * classes ignore a location entirely, so a lone coordinate there changes nothing and passes.
     */
    if (OBSERVER_EVENTS.has(input.event) && hasLatitude !== hasLongitude) {
      throw ctx.fail(
        'incomplete_observer',
        `Observer ${hasLatitude ? 'latitude' : 'longitude'} was supplied without ${hasLatitude ? 'longitude' : 'latitude'}.`,
      );
    }
    if (hasObserver && OBSERVER_EVENTS.has(input.event) && !isModeledElevation(input.elevation)) {
      throw ctx.fail('invalid_elevation');
    }
    if (BODY_EVENTS.has(input.event) && !input.body) {
      throw ctx.fail('body_required');
    }

    const observer = hasObserver
      ? {
          latitude: input.latitude as number,
          longitude: input.longitude as number,
          elevation: input.elevation,
        }
      : undefined;

    const served = Math.min(input.count, EVENTS_PER_CALL);
    const records = svc.findEvents(input.event, {
      start,
      count: served,
      ...(input.body ? { body: input.body } : {}),
      ...(input.body2 ? { body2: input.body2 } : {}),
      ...(input.shower?.trim() ? { shower: input.shower } : {}),
      ...(observer ? { observer } : {}),
      ...(timezone ? { timezone } : {}),
    });

    ctx.log.info('Found events', { event: input.event, count: records.length });
    ctx.enrich.total(records.length);

    /**
     * Every search is unbounded except by the supported span, so fewer than `served` means
     * the span ended; a full `served` short of `count` means the cap held the rest back. The
     * two never coincide, so `notice` — last-wins across enrichment writers — has one writer.
     */
    const last = records.at(-1);
    const spanEnd = `The search reached the end of the supported span (${SUPPORTED_SPAN.lastYear}) after ${records.length} of ${input.count} requested events; no occurrence after ${SUPPORTED_SPAN.lastYear} is computed.`;
    if (records.length < served) {
      ctx.enrich.notice(spanEnd);
    } else if (input.count > served && last) {
      /**
       * A 20th event within the resume offset of the span end puts the resume start past
       * it, where every call fails time_out_of_range. The offset is shorter than the gap to
       * the next event of the class, so no event lies in that window and the span ended.
       */
      const offset = ECLIPSE_EVENTS.has(input.event) ? ECLIPSE_RESUME_OFFSET_MS : RESUME_OFFSET_MS;
      const resumeAt = new Date(Date.parse(last.timeUtc) + offset);
      if (resumeAt.getUTCFullYear() > SUPPORTED_SPAN.lastYear) {
        ctx.enrich.notice(spanEnd);
      } else {
        ctx.enrich.truncated({
          shown: records.length,
          cap: EVENTS_PER_CALL,
          guidance: `Returned ${records.length} of the ${input.count} requested events (${EVENTS_PER_CALL} per call). Re-call with start ${resumeAt.toISOString()} and count ${input.count - records.length} for the rest.`,
        });
      }
    }

    const out: FindEventsOutputType = {
      events: records.map((r) => ({
        event: r.event,
        time_utc: r.timeUtc,
        ...(r.timeLocal ? { time_local: r.timeLocal } : {}),
        ...(r.kind ? { kind: r.kind } : {}),
        ...(r.obscuration !== undefined ? { obscuration: r.obscuration } : {}),
        ...(r.localVisible !== undefined ? { local_visible: r.localVisible } : {}),
        ...(r.contactAltitudesDegrees
          ? { contact_altitudes_degrees: r.contactAltitudesDegrees }
          : {}),
        ...(r.contactAzimuthsDegrees ? { contact_azimuths_degrees: r.contactAzimuthsDegrees } : {}),
        ...(r.contacts ? { contacts: r.contacts } : {}),
        ...(r.contactsLocal ? { contacts_local: r.contactsLocal } : {}),
        ...(r.peakLatitudeDegrees !== undefined
          ? { peak_latitude_degrees: r.peakLatitudeDegrees }
          : {}),
        ...(r.peakLongitudeDegrees !== undefined
          ? { peak_longitude_degrees: r.peakLongitudeDegrees }
          : {}),
        ...(r.which ? { which: r.which } : {}),
        ...(r.quarter ? { quarter: r.quarter } : {}),
        ...(r.body ? { body: r.body } : {}),
        ...(r.body2 ? { body2: r.body2 } : {}),
        ...(r.separationDegrees !== undefined ? { separation_degrees: r.separationDegrees } : {}),
        ...(r.conjunctionKind ? { conjunction_kind: r.conjunctionKind } : {}),
        ...(r.elongationDegrees !== undefined ? { elongation_degrees: r.elongationDegrees } : {}),
        ...(r.visibility ? { visibility: r.visibility } : {}),
        ...(r.apsisKind ? { apsis_kind: r.apsisKind } : {}),
        ...(r.distanceKm !== undefined ? { distance_km: r.distanceKm } : {}),
        ...(r.distanceAu !== undefined ? { distance_au: r.distanceAu } : {}),
        ...(r.shower ? { shower: r.shower } : {}),
        ...(r.showerCode ? { shower_code: r.showerCode } : {}),
        ...(r.zhrHasPlus !== undefined ? { zhr_has_plus: r.zhrHasPlus } : {}),
        ...(r.calendarEdition !== undefined ? { calendar_edition: r.calendarEdition } : {}),
        ...(r.zhr !== undefined ? { zhr: r.zhr } : {}),
        ...(r.radiantRaHours !== undefined ? { radiant_ra_hours: r.radiantRaHours } : {}),
        ...(r.radiantDecDegrees !== undefined ? { radiant_dec_degrees: r.radiantDecDegrees } : {}),
        ...(r.activityStartDate ? { activity_start_date: r.activityStartDate } : {}),
        ...(r.activityEndDate ? { activity_end_date: r.activityEndDate } : {}),
        ...(r.moonIlluminatedFraction !== undefined
          ? { moon_illuminated_fraction: r.moonIlluminatedFraction }
          : {}),
        ...(r.radiantAltitudeDegrees !== undefined
          ? { radiant_altitude_degrees: r.radiantAltitudeDegrees }
          : {}),
        ...(r.sunAltitudeDegrees !== undefined
          ? { sun_altitude_degrees: r.sunAltitudeDegrees }
          : {}),
      })),
    };
    return out;
  },

  format: (r) => {
    const count = r.events.length;
    const lines: string[] = [`## ${count} event${count === 1 ? '' : 's'} found`];
    for (const e of r.events) {
      let headline = `### ${e.event}`;
      if (e.which) headline += ` (${e.which})`;
      if (e.quarter) headline += ` (${e.quarter})`;
      if (e.body) headline += ` — ${e.body}${e.body2 ? ` and ${e.body2}` : ''}`;
      if (e.shower) headline += ` — ${e.shower}`;
      if (e.shower_code) headline += ` (${e.shower_code})`;
      lines.push(headline);
      lines.push(`time_utc: ${e.time_utc}${e.time_local ? ` | time_local: ${e.time_local}` : ''}`);
      if (e.kind) lines.push(`**Kind:** ${e.kind}`);
      if (e.conjunction_kind) lines.push(`**Conjunction:** ${e.conjunction_kind}`);
      if (e.separation_degrees !== undefined)
        lines.push(`**Separation:** ${num(e.separation_degrees, 3, '°')}`);
      if (e.obscuration !== undefined)
        lines.push(
          `**Obscuration:** ${e.obscuration === null ? 'unavailable' : pct(e.obscuration, 1)}`,
        );
      if (e.local_visible !== undefined)
        lines.push(`**Locally visible:** ${e.local_visible ? 'yes' : 'no'}`);
      if (e.peak_latitude_degrees !== undefined && e.peak_longitude_degrees !== undefined)
        lines.push(
          `**Peak location:** lat ${num(e.peak_latitude_degrees, 1, '°')}, lon ${num(e.peak_longitude_degrees, 1, '°')}`,
        );
      if (e.elongation_degrees !== undefined)
        lines.push(`**Elongation:** ${num(e.elongation_degrees, 1, '°')}`);
      if (e.visibility) lines.push(`**Apparition:** ${e.visibility}`);
      if (e.apsis_kind) lines.push(`**Apsis:** ${e.apsis_kind}`);
      if (e.distance_km !== undefined) lines.push(`**Distance:** ${num(e.distance_km, 0, ' km')}`);
      if (e.distance_au !== undefined) lines.push(`**Distance:** ${sig(e.distance_au, 6, ' AU')}`);
      if (e.zhr !== undefined)
        lines.push(`**ZHR:** ${e.zhr}${e.zhr_has_plus ? '+' : ''} (IMO ${e.calendar_edition})`);
      const radiant = [
        e.radiant_ra_hours !== undefined ? `RA ${num(e.radiant_ra_hours, 2, 'h')}` : '',
        e.radiant_dec_degrees !== undefined ? `Dec ${num(e.radiant_dec_degrees, 1, '°')}` : '',
      ].filter(Boolean);
      if (radiant.length > 0) lines.push(`**Radiant (J2000):** ${radiant.join(', ')}`);
      if (e.activity_start_date && e.activity_end_date)
        lines.push(`**Activity:** ${e.activity_start_date} to ${e.activity_end_date}`);
      if (e.moon_illuminated_fraction !== undefined)
        lines.push(`**Moon illuminated:** ${pct(e.moon_illuminated_fraction, 1)}`);
      if (e.radiant_altitude_degrees !== undefined)
        lines.push(`**Radiant altitude:** ${num(e.radiant_altitude_degrees, 1, '°')}`);
      if (e.sun_altitude_degrees !== undefined)
        lines.push(`**Sun altitude:** ${num(e.sun_altitude_degrees, 1, '°')}`);
      /**
       * A phase the eclipse never reaches renders as `none`, the null both records carry.
       * Each local time is paired with its UTC contact by phase name.
       */
      if (e.contacts) {
        const local = new Map(
          Object.entries(e.contacts_local ?? {}).map(([k, v]) => [k.replace(/_local$/, ''), v]),
        );
        const parts = Object.entries(e.contacts).map(([k, utc]) => {
          const phase = k.replace(/_utc$/, '');
          const at = local.get(phase);
          return `${phase} ${utc ?? 'none'}${at ? ` (local ${at})` : ''}`;
        });
        if (parts.length > 0) lines.push(`**Contacts:** ${parts.join(', ')}`);
      }
      if (e.contact_altitudes_degrees) {
        const parts = Object.entries(e.contact_altitudes_degrees).map(([phase, altitude]) => {
          const azimuth = e.contact_azimuths_degrees?.[phase];
          const direction = typeof azimuth === 'number' ? ` az ${num(azimuth, 1, '°')}` : '';
          return `${phase} ${altitude === null ? 'none' : num(altitude, 1, '°')}${direction}`;
        });
        if (parts.length > 0) lines.push(`**Contact altitudes:** ${parts.join(', ')}`);
      }
    }
    return [{ type: 'text', text: lines.join('\n') }];
  },
});
