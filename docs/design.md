# astronomy-mcp-server — Design

Observational astronomy computed in-process. Five keyless, offline, deterministic tools wrap
[`astronomy-engine`](https://github.com/cosinekitty/astronomy) (v2.1.19, MIT, zero deps,
sub-arcminute accuracy) to answer "what's in the sky from here, and when." Two gates enable
three network tools. JPL provides Horizons ephemerides and close approaches to Earth.
CelesTrak supplies orbital elements for satellite predictions.

---

## MCP Surface

### Tools

| Tool | Summary | readOnlyHint | openWorldHint | Key inputs | Output shape |
|---|---|---|---|---|---|
| `astronomy_get_sky_position` | Apparent position of a body, catalog star or fixed J2000 direction for an observer + time: equatorial (RA/Dec), horizontal (alt/az), ecliptic lon/lat, distance, magnitude, angular diameter, phase angle/fraction, angular distance from the Sun and (except for the Moon itself) the Moon, constellation. For a solar-system body it also carries that body card (type, mean radius, naked-eye) inline, so a resource-less client reaches it without a second surface; absent for stars and fixed directions. The atomic "where is X right now." Topocentric by default. | `true` | `false` | `body`, `star` or `ra_hours` + `dec_degrees`, `latitude`, `longitude`, `elevation?`, `time?`, `timezone?` | single position record |
| `astronomy_get_rise_set` | Rise, set, and culmination (transit) times for a body, catalog star or fixed J2000 direction at a location/date, plus altitude and target measurements at transit. A non-blank `star` takes precedence over `body`, resolves as on `astronomy_get_sky_position`, and is echoed as its catalog name. For the Sun, also the three twilight pairs (civil/nautical/astronomical), each a dusk and the following dawn. Searches forward from `start`; returns the next `count` cycles (default 1; 31 per call, `count` up to 366 returns the first 31 with a notice naming the `start` that continues). A body already above the horizon at `start` yields a partial first cycle (null `rise`, the imminent `set`) rather than a set paired with the following day's rise. When the Sun is down and the first cycle's day begins after `start`, `night_in_progress` carries the preceding night, including polar nights without a sunset. | `true` | `false` | `body`, `star` or `ra_hours` + `dec_degrees`, `latitude`, `longitude`, `elevation?`, `height_above_horizon?`, `start?`, `count?`, `timezone?` | array of rise/set/transit events + `night_in_progress?` |
| `astronomy_get_moon_phase` | Moon phase for a date: illuminated fraction, phase name, age (days since new), phase longitude (Moon–Sun ecliptic-longitude difference), and the next four quarter phases (new/first/full/last) with timestamps and geocentric distances. | `true` | `false` | `time?`, `timezone?` | phase record + next 4 quarters |
| `astronomy_find_events` | Search upcoming sky events from a start time, consolidated by an `event` enum. Both eclipse classes take an optional observer: solar eclipses are global without one (peak location for total/annular) and local with one; lunar contact times are geocentric, and an observer adds local visibility + the Moon's altitude and azimuth at each contact. With a `timezone`, an eclipse also carries its contacts on the local clock (`contacts_local`). `meteor_shower` returns the maxima of nine major annual showers from a table bundled from the IMO 2027 Meteor Shower Calendar (ZHR, J2000 radiant, activity dates, the Moon's geocentric illuminated fraction), `shower` narrows it to one by IMO code or name, and an observer adds the radiant's and the Sun's altitude at the maximum. The rest are geocentric. Returns the next `count` occurrences (default 1; 20 per call, `count` up to 200 returns the first 20 with a notice naming the `start` that continues), stopping at the end of 2100. `body` is required for `opposition`, `conjunction`, `max_elongation`, and `perigee_apogee`; a `conjunction` with `body` alone is that planet's conjunction with the Sun, and `body2` makes it a two-body conjunction (the Moon or a planet) with `separation_degrees`. | `true` | `false` | `event`, `start?`, `count?`, `body?`, `body2?`, `shower?`, `latitude?`, `longitude?`, `elevation?`, `timezone?` | array of event records |
| `astronomy_list_visible` | Workflow flagship. For a location + instant, iterate every naked-eye body (sun, moon, planets; optional bundled bright stars), compute alt/az, filter to `altitude >= min_altitude`, return a ranked "what's up" list with a visibility note and each body's angular distance from the Sun and, except for the Moon itself, from the Moon. Above-horizon objects rank first. Each note accounts for the horizon, daylight, civil twilight, and the Sun's glare. `time` is a single evaluation instant, not a window — for "tonight" pick a time after astronomical dusk. | `true` | `false` | `latitude`, `longitude`, `elevation?`, `time?`, `timezone?`, `min_altitude?`, `include_stars?` | ranked visible-body list + sky condition |
| `astronomy_get_ephemeris` | *(gated)* JPL Horizons ephemeris for an asteroid, comet, spacecraft or major body. Astrometric ICRF (J2000) RA/Dec, distance, magnitude, constellation, Sun elongation and side, Moon separation and illumination. An observer adds alt/az, sky condition and Moon horizon state. Gregorian years 0100–9999, with UTC or numeric offsets and fractional seconds. Defaults to now through 24 h later at `1h` steps. A positive count plus `m`, `h`, `d`, `mo` or `y` sets the interval. Equal bounds give one row. Pages default to 200 rows and clamp at 89,999 with a continuation when needed. | `true` | `true` | `designation`, `latitude?`, `longitude?`, `elevation?`, `start?`, `stop?`, `step?`, `limit?`, `timezone?` | time-series of positions |
| `astronomy_find_close_approaches` | *(gated)* JPL CAD asteroid and comet encounters with Earth. Defaults to now through 60 days later within 0.05 au, including single-object searches. | `true` | `true` | `start?`, `stop?`, `max_distance_au?`, `designation?`, `sort?`, `limit?`, `offset?` | resolved filters, approaches, optional next offset and total via enrichment |
| `astronomy_get_satellite_passes` | *(extension, gated)* Visible passes of a satellite (ISS, by NORAD catalog number or catalog name) over an observer in the next `days` (default 7; 10 per call, `days` up to 30 searches the first 10 with a notice naming the `start` and `days` that continue). Fetches the GP element set from CelesTrak as OMM JSON, propagates with SGP4 (offline), returns pass rise/peak/set (rise and set within 1 s) with alt/az; a pass is kept when its visible stretch — satellite above the horizon and sunlit while the Sun is below −6° — reaches 10° elevation, and the stretch is returned as the eight `visible_*` fields. Exactly one of `norad_id` and `name` is required; a fixed alias table resolves the common names ISS / International Space Station, Hubble / Hubble Space Telescope / HST, and Tiangong / CSS / Chinese Space Station to their catalog numbers, and any other `name` is a case-insensitive substring match, so a broad one is rejected with the matching objects to choose from. A pass rising inside the window is reported through its set even when that falls after the window ends. NORAD IDs and names are found at celestrak.org or heavens-above.com. | `true` | `true` | one of `norad_id` / `name`, plus `latitude`, `longitude`, `elevation?`, `days?`, `start?`, `timezone?` | array of visible passes |

Eight tools total. Five always run offline. Two JPL tools share one gate and satellite passes have a separate gate.

### Resources

| URI Template | Description | Pagination |
|---|---|---|
| `astronomy://body/{body}` | Static reference card for a solar-system body: canonical name, type (star/planet/moon/dwarf), mean radius (km), and whether it's naked-eye visible. `{body}` must be one of the closed enum values (`sun`, `moon`, `mercury` … `pluto`). Injectable context for clients that support resources; mirrors the bundled body table. | none |

One resource. The body table is small and bounded (12 bodies); every datum it exposes is
also reachable through tool output (`astronomy_get_sky_position` returns the same body
metadata inline), so tool-only clients lose nothing. No per-event or per-position resource —
those are query-shaped, not URI-addressable.

### Prompts

| Name | Description | Args |
|---|---|---|
| `astronomy_stargazing_plan` | Structures a "plan tonight's stargazing from <place>" workflow: resolve coordinates, find the twilight window, check moon brightness and whether the moon is above the horizon during it, list visible bodies, check for a meteor shower active that night (`astronomy_find_events` `meteor_shower`, searched from four weeks before the night), and (cross-server) prompt for cloud-cover via a weather server. Emits a message template that chains the tools in order. Each step that picks a time is anchored to the requested date in the observer resolved IANA zone rather than UTC midnight, and the visibility step sets `include_stars` so the bundled bright stars are not silently omitted. | `location` (string), `date?` (ISO date) |

One prompt. It encodes the flagship cross-tool + cross-server workflow (see Workflow
Analysis #4) as a reusable template for clients that surface prompts.

---

## Overview

`astronomy-mcp-server` is the `calculator` / `reference-data` pattern applied to the sky: the
server **is** the source of truth for positional astronomy, so the core is keyless, offline,
and deterministic. Given `(body, time, observer)` every core tool returns byte-identical
output — no network, no rate limit, no API key. It computes geometry (where a body is, when
an event happens), not astrophysics.

The compute core wraps `astronomy-engine`, a pure-TypeScript ephemeris library with
sub-arcminute accuracy and zero runtime dependencies. The fleet already has terrestrial
weather (`open-meteo`, `nws`), space *weather* (`noaa-spaceweather`), and dark-sky locations
(`national-parks`), but nothing that answers "what's in the sky." This server fills the
observational-astronomy gap and composes naturally with the weather servers for the full
"is tonight good for stargazing, and what will I see" question.

The primary agent workflows: (1) "what planets and bright objects are visible tonight from
here" — `astronomy_list_visible`, the one-call flagship; (2) "when does the sun/moon rise,
set, and when is it dark" — `astronomy_get_rise_set`; (3) "when is the next full moon /
eclipse / opposition" — `astronomy_get_moon_phase` and `astronomy_find_events`; (4) "where
is Mars right now" — `astronomy_get_sky_position`. Optional extensions find Earth encounters
via JPL CAD, track targets with JPL Horizons and predict satellite passes via CelesTrak
GP element sets + SGP4.

Observer location (lat/lon + optional elevation) and an ISO 8601 UTC instant are the
universal inputs across every tool. Output carries both UTC and observer-local time; the
caller passes an IANA timezone, or derives one upstream by composing with `reference-data`
(tz lookup) or `openstreetmap` (geocode a place name → coordinates).

## Requirements

**Functional**

- Compute apparent topocentric position (equatorial, horizontal, ecliptic) + magnitude,
  angular diameter, phase, and constellation for Sun, Moon, Mercury–Neptune, Pluto.
- Compute rise/set/culmination and twilight (civil −6°, nautical −12°, astronomical −18°).
- Compute moon phase, illumination, age, and the next four lunar quarters.
- Search forward for ten event classes under one `event` enum: `solar_eclipse`,
  `lunar_eclipse`, `equinox`, `solstice`, `moon_quarter`, `opposition`, `conjunction`,
  `max_elongation`, `perigee_apogee`, `meteor_shower`. Eclipses report observer-local
  circumstances when an observer is supplied; solar eclipses without one are global.
  `meteor_shower` returns the maxima of nine major annual showers from a bundled table, and an
  observer adds the radiant's and the Sun's altitude at each. Every search stops at the end of
  the supported span (2100).
- "What's visible now" workflow: enumerate naked-eye bodies, filter by minimum altitude, rank,
  annotate with a human-readable visibility note, and gate by sun altitude
  (daylight/twilight/dark).
- Bundle a bright-star subset so the catalog-backed star slots (`DefineStar`) answer for
  named stars in `astronomy_list_visible`, `astronomy_get_sky_position`, and
  `astronomy_get_rise_set`.
- Extensions (config-gated): JPL CAD Earth encounters, JPL Horizons ephemerides, CelesTrak GP/OMM + SGP4
  satellite pass prediction.

**Non-functional**

- Core tools: no network, no auth, no key, fully deterministic. Cloudflare Workers-portable
  (pure JS, no native deps, no DuckDB).
- Times are ISO 8601 UTC on the wire; default elevation 0 m. Output includes observer-local
  time when a timezone is supplied.
- `astronomy-engine` is MIT-licensed — attribute Don Cross in the README/NOTICE; no runtime
  attribution obligation on tool output.
- Extension HTTP sources are keyless but rate-limited and best-effort; they are
  `openWorldHint: true` and must degrade loudly (throw a recovery-bearing error), never
  silently fall back to the core.

**Out of scope (v1)**

- Astrophysics (stellar evolution, spectra, exoplanet physics). Exoplanet archive (NASA TAP)
  is a plausible sibling tool, deferred.
- Deep-sky catalog objects (Messier/NGC galaxies, nebulae) beyond the bright-star subset.
- Light-pollution / Bortle modeling, cloud cover, transparency — those compose from
  `national-parks` and the weather servers, not computed here.
- Historical-only or BCE-range queries beyond `astronomy-engine`'s supported span
  (≈1900–2100 high accuracy).

## Data Model

The wire contracts. `astronomy-engine` returns radians/sidereal-hours in places; the service
layer normalizes to the units below before they reach a schema.

**Observer and time inputs where supported**

```ts
latitude:  number   // decimal degrees, [-90, 90].   z.number().min(-90).max(90)
longitude: number   // decimal degrees, [-180, 180]. z.number().min(-180).max(180)
elevation: number   // meters above sea level, default 0. z.number().default(0)
time:      string   // ISO 8601 instant, default now. Zone-free input is UTC.
timezone:  string   // optional IANA zone, validated by Intl.DateTimeFormat. Output only.
```

`Observer` maps to `new Observer(latitude, longitude, height)`. Core and satellite calculations
use elevations in meters from −500 to 100,000 inclusive. Rise/set applies that range to
reference terrain. Horizons has separate observer bounds. Events ignore elevation unless
the event uses the supplied site.

An empty `timezone` uses the deployment default, as does omission. For historical offsets
with seconds, round the offset to the nearest minute and shift the clock by that same
amount. An empty string also leaves optional `body` and `body2` unset and takes the
Horizons defaults for `start`, `stop` and `step`. A whitespace-only timestamp is invalid.

**Body identifier** — a closed enum, not a free string:

```ts
type Body =
  | 'sun' | 'moon'
  | 'mercury' | 'venus' | 'mars' | 'jupiter' | 'saturn' | 'uranus' | 'neptune'
  | 'pluto'
// lower-cased on the wire; mapped to astronomy-engine's `Body.Sun` … `Body.Pluto`.
// Named bright stars (e.g. "sirius") are addressed via a separate `star` field where
// supported, resolved through the bundled catalog into a DefineStar slot — NOT folded
// into this enum (the engine's Body enum has only 8 user-star slots).

// A non-blank `star` takes precedence over `body`, a blank one falls through to it, and
// omitting all target inputs fails with `body_required`. `star` accepts a common name or
// Bayer designation (e.g. "Sirius", "Alpha Centauri", "Polaris") — matched
// case-insensitively against the bundled 32-star catalog. A designation's Greek letter may
// be a symbol (α) and its constellation an IAU abbreviation (CMa): "α CMa", "Alpha CMa", and
// "Alpha Canis Majoris" all resolve to Sirius. Unknown names throw `star_not_found`, listing
// every catalog star. Hyphens, underscores and whitespace separate name components.
// Valid on `astronomy_get_sky_position` and `astronomy_get_rise_set`; `astronomy_list_visible`
// uses `include_stars` (boolean, default false) to include catalog stars meeting the same minimum altitude as the bodies.
```

Both single-target tools also accept a fixed J2000 direction (`ra_hours` in [0, 24),
`dec_degrees` in [−90, 90]). Supply both without a body or nonblank star. A synchronous
`DefineStar` slot at negligible parallax applies precession, nutation and aberration.
The direction stays fixed even if copied from a moving object's ephemeris. Its `body`
label includes the coordinates, for example `RA 0.7123h Dec +41.2690° (J2000)`. Distance,
magnitude, diameter, phase angle and illuminated fraction are null. Only solar-system
targets get `body_metadata` on the single-position tool.

**SkyPosition** (output of `astronomy_get_sky_position`, shared fields in `astronomy_list_visible`):

```ts
{
  body: string;              // echoed identifier
  time_utc: string;          // ISO 8601 UTC
  time_local?: string;       // ISO 8601 with tz offset, present iff timezone supplied
  equatorial: {              // from Equator(body, t, obs, ofdate=true, aberration=true)
    ra_hours: number;        // right ascension, sidereal hours [0,24)
    dec_degrees: number;     // declination [-90,90]
    distance_au: number | null;     // null only for a fixed direction
  };
  horizontal: {              // from Horizon(t, obs, ra, dec, 'normal')  — refraction-corrected
    altitude_degrees: number;  // .altitude, negative = below horizon
    azimuth_degrees: number;   // .azimuth, 0=N 90=E 180=S 270=W
    above_horizon: boolean;    // altitude > 0
  };
  ecliptic: { longitude_degrees: number; latitude_degrees: number }; // apparent of date, Rotation_EQD_ECT applied to the equatorial vector
  magnitude: number | null;  // Illumination().mag — null for bodies it can't compute
  angular_diameter_arcsec: number | null;  // 2*atan(radius_km / (dist_au*AU_KM)), null for point sources
  phase_angle_degrees: number | null;      // Illumination().phase_angle
  illuminated_fraction: number | null;     // Illumination().phase_fraction, 0..1
  sun_elongation_degrees: number;          // AngleFromSun(body, t), geocentric, 0..180; 0 for the Sun
  moon_separation_degrees?: number; // apparent topocentric center-to-center angle before refraction, omitted for the Moon, independent of the horizon and list filters
  constellation: { abbreviation: string; name: string };  // Constellation(ra, dec) of the J2000 Equator(…, ofdate=false, aberration=false), not the of-date equatorial above
}
```

`height_above_horizon` is the observer’s vertical clearance above the reference terrain or sea surface. A positive value lowers the modeled horizon for rise and set. Twilight keeps its geometric thresholds and is reported only within the resulting night.

**RiseSetEvent** (array element of `astronomy_get_rise_set`):

```ts
{
  rise_utc: string | null;          // SearchRiseSet(dir=+1) → null if no rise in window (circumpolar)
  set_utc: string | null;           // SearchRiseSet(dir=-1) → null if never sets
  transit_utc: string | null;       // SearchHourAngle(hourAngle=0)
  transit_altitude_degrees: number | null;
  // Evaluated at transit_utc. Applicable values are null without a transit.
  transit_magnitude?: number | null;                // planets including Pluto and Moon
  transit_angular_diameter_arcsec?: number | null;  // planets including Pluto and Moon
  transit_moon_separation_degrees?: number | null;  // planets, stars and fixed directions
  transit_moon_illuminated_fraction?: number | null; // all except the Sun
  rise_local?: string; set_local?: string; transit_local?: string;  // iff timezone supplied
  // Sun-only, present when the target is body 'sun', never with a `star`. Each pair spans the
  // night after this cycle's set: dusk that evening, dawn the following morning (a day after this
  // cycle's rise). Each depth is searched only up to the next day's sunrise or culmination; an
  // absent crossing is null.
  twilight?: {
    civil:        { dawn_utc: string | null; dusk_utc: string | null; dawn_local?: string | null; dusk_local?: string | null };  // SearchAltitude(-6)
    nautical:     { dawn_utc: string | null; dusk_utc: string | null; dawn_local?: string | null; dusk_local?: string | null };  // SearchAltitude(-12)
    astronomical: { dawn_utc: string | null; dusk_utc: string | null; dawn_local?: string | null; dusk_local?: string | null };  // SearchAltitude(-18)
    // *_local fields present iff timezone supplied, matching rise_local / set_local pattern
  };
  note?: string;  // e.g. "Circumpolar — never sets at this latitude/date."
}
// envelope:
{
  body: string;              // body, resolved catalog name or fixed coordinate label
  events: RiseSetEvent[];
  // Sun-only: present when the Sun is below the horizon and the first cycle's day begins after
  // `start`. Holds the preceding night, bounded from the previous culmination or a later sunset
  // to the first day's sunrise or culmination. Times before `start` remain included; a night
  // already owned by the first cycle is not repeated here. A
  // continuation call repeats here the night the previous call's last cycle carried. Same
  // three-pair shape as `twilight`; not one of `events`, not counted by `count`.
  night_in_progress?: { civil; nautical; astronomical };
}
// Truncation is reported via the enrichment block: { totalCount; truncated?; shown?; cap?; notice? }.
//   A `count` past the 31-per-call cap (ceiling 366) serves the first 31 and `notice` names the
//   exact `start` and `count` that continue the series — or, when the next cycle starts after
//   2100, says no call can.
```

**MoonPhase** (output of `astronomy_get_moon_phase`):

```ts
{
  time_utc: string;
  phase_longitude_degrees: number;  // MoonPhase(t): Moon−Sun ecliptic longitude, 0=new 90=first 180=full 270=last
  illuminated_fraction: number;     // Illumination(Moon).phase_fraction, 0..1
  phase_name: string;               // principal name within ±6° inclusive, crescent or gibbous otherwise
  age_days: number;                 // days since previous new moon (synodic age)
  next_quarters: Array<{            // SearchMoonQuarter + 3× NextMoonQuarter
    quarter: 'new' | 'first_quarter' | 'full' | 'last_quarter';  // from .quarter index 0..3
    time_utc: string;
    time_local?: string;
    distance_km: number;     // center-to-center Earth–Moon distance at the exact quarter
  }>;  // length 4
}
```

**EventRecord** (array element of `astronomy_find_events`; shape varies by `event`, discriminated):

```ts
// common: { event: string; time_utc: string; time_local?: string }
// Eclipse contact times are emitted under a `contacts` record (phase → ISO 8601 UTC | null),
// not as flat *_utc fields. With a timezone, an eclipse also carries `contacts_local`: the same
// phases keyed <phase>_local, null wherever `contacts` is null, each with the zone offset in
// force at that contact's own instant; present exactly when `time_local` is. Apsis classification is `apsis_kind` (not `kind`, which is the
// eclipse-classification field).
// + per-event detail:
//
//   Both eclipse classes take an optional observer (latitude + longitude together; one alone
//   throws incomplete_observer). With one, the record adds local circumstances:
//     local_visible: boolean                          // eclipsed body above the horizon at ANY contact
//     contact_altitudes_degrees: { <phase>: number|null }  // bare phase keys; null = phase not reached
//     contact_azimuths_degrees: { <phase>: number|null }  // clockwise from north, same keys and nulls, retained below the horizon
//
//   solar_eclipse  → with observer (SearchLocalSolarEclipse — only eclipses with the Sun up at first
//                    or last contact, so local_visible is always true):
//                    { kind: 'partial'|'annular'|'total'; obscuration: number;
//                      contacts: { partial_begin_utc, total_begin_utc, peak_utc, total_end_utc, partial_end_utc };
//                      local_visible; contact_altitudes_degrees; contact_azimuths_degrees }
//                    without observer (SearchGlobalSolarEclipse):
//                    { kind; obscuration: number|null; contacts: { peak_utc };
//                      peak_latitude_degrees?, peak_longitude_degrees? }  // total/annular only; no local_visible
//   lunar_eclipse  → { kind: 'penumbral'|'partial'|'total'; obscuration: number|null;
//                      contacts: { penumbral_begin_utc, partial_begin_utc, total_begin_utc, peak_utc, … } }
//                    // contact times are geocentric; with an observer adds local_visible and
//                    // contact_altitudes_degrees and contact_azimuths_degrees for all seven phases.
//   equinox        → { which: 'march'|'september' }
//   solstice       → { which: 'june'|'december' }
//   moon_quarter   → { quarter: 'new'|'first_quarter'|'full'|'last_quarter'; distance_km; distance_au } // Earth and Moon centers
//
// Events that REQUIRE input `body` (throws body_required without it):
//   opposition     → { body: string }                         // SearchRelativeLongitude(body, 0)
//   conjunction    → { body: string; conjunction_kind?: 'inferior'|'superior' }  // with the Sun: 180; mercury/venus also 0 (inferior)
//                    with input `body2` (Moon or a planet, other than `body`; sun/earth not accepted as `body`):
//                    { body; body2: string; separation_degrees: number }  // equal ecliptic longitude seen from
//                    // Earth's center; the separation at that instant, not always the closest approach.
//                    body2 on any other event, the same body twice, or sun/earth as `body` → invalid_body_pair
//   max_elongation → { body: string; elongation_degrees: number; visibility: 'morning'|'evening' }  // SearchMaxElongation (mercury/venus only; other bodies throw body_not_supported)
//   perigee_apogee → { body: 'moon'|<planet>; apsis_kind: 'perigee'|'apogee'|'perihelion'|'aphelion'; distance_km: number; distance_au: number }
//                    // moon → SearchLunarApsis; planet → SearchPlanetApsis
//
//   meteor_shower  → { shower: string; shower_code: string; zhr: number;
//                      zhr_has_plus: boolean; calendar_edition: number;
//                      radiant_ra_hours: number; radiant_dec_degrees: number;   // J2000
//                      activity_start_date: string; activity_end_date: string;  // YYYY-MM-DD UTC
//                      moon_illuminated_fraction: number }                      // geocentric
//                    // Project Table 5 of the 2027 IMO calendar by solar longitude, with activity
//                    // bounds anchored at noon UT around the 2027 peak. calendar_edition stays
//                    // 2027 in other years. Preserve the printed plus (QUA 80+, PER 110+, LEO 15+)
//                    // without assuming a lower bound or forecasting outbursts.
//                    // Optional input `shower` (IMO code or name) narrows to one; a miss throws
//                    // shower_not_found. With an observer (latitude + longitude together; one alone
//                    // throws incomplete_observer) the record adds radiant_altitude_degrees (radiant
//                    // precessed to the date) and sun_altitude_degrees at the maximum.
//
// Truncation is reported via the enrichment block: { totalCount; truncated?; shown?; cap?; notice? }.
//   A `count` past the 20-per-call cap (ceiling 200) serves the first 20 and `notice` names the exact
//   `start` (one hour past the last event returned, ten days past the last eclipse) and `count`
//   that continue the series, or reports that the search reached the end of 2100.
```

**`astronomy_list_visible` additional inputs (beyond the shared observer/time block):**

```ts
min_altitude: number   // minimum altitude filter in degrees, default 0. z.number().min(-90).max(90).default(0)
                       // Positive values require clearance. Negative values include bodies below the horizon.
include_stars: boolean // include catalog bright stars in the output, default false. z.boolean().default(false)
                       // When true, iterates the bundled 32-star catalog and includes
                       // entries at or above min_altitude alongside planets. Allocates DefineStar slots per call.
```

**VisibleBody** (array element of `astronomy_list_visible`) — a `SkyPosition` (above) plus:

```ts
{
  …SkyPosition,
  rank: number;               // 1-based, above-horizon first, then magnitude ascending and altitude descending
  visibility_note: string;    // "Venus, mag -4.1, 12° above the W horizon — very bright"
                              // "Mars, mag 1.2, 35° above the W horizon — daylight, not naked-eye visible"
}
// envelope adds:
{
  sky_condition: 'daylight' | 'civil_twilight' | 'nautical_twilight' | 'astronomical_twilight' | 'dark';
  sun_altitude_degrees: number;   // the gate value
}
```

**EphemerisPoint** (element of `astronomy_get_ephemeris` output array):

```ts
{
  time_utc: string;           // ISO 8601 UTC step instant
  time_local?: string;        // whenever a zone applies, including geocentric requests
  ra_hours: number;           // right ascension [0,24), astrometric ICRF (J2000) — Horizons quantity 1, not apparent of date
  dec_degrees: number;        // declination [-90,90], astrometric ICRF (J2000)
  distance_au: number;        // observer-to-body distance in AU
  magnitude: number | null;   // apparent magnitude, null when Horizons omits it
  constellation: { abbreviation: string; name: string };  // Constellation(ra_hours, dec_degrees), in-process — J2000 is the frame it reads
  sun_elongation_degrees: number | null;     // Horizons quantity 23 S-O-T, from the observer when supplied, else Earth's center; null when the column has no number
  visibility: 'morning' | 'evening' | null;  // the S-O-T /r code: /L (leads the Sun) → morning, /T (trails) → evening, /? or none → null
  moon_separation_degrees: number | null;    // quantity 25, T-O-M
  moon_illuminated_fraction: number | null;  // MN_Illu% / 100
  // iff observer supplied:
  altitude_degrees?: number;  // APPARENT=REFRACTED
  azimuth_degrees?: number;   // clockwise from north
  sky_condition?: 'daylight' | 'civil_twilight' | 'nautical_twilight' | 'astronomical_twilight' | 'dark' | null;
  moon_above_horizon?: boolean | null;
}
// envelope:
{
  designation: string;        // echoed input designation
  target_name?: string;       // the object Horizons resolved ("Target body name:" header), iff present
  points: EphemerisPoint[];
}
// Truncation is reported out-of-band via the enrichment block, not in the output object:
//   enrichment: { truncated: boolean; shown: number; cap: number; dropped?: number }   // applied page size, default 200
//   Each request includes up to one extra scheduled instant to detect a continuation.
//   A `stop` equal to `start` returns the single row there.
//   Fractional seconds in `start` are kept on every row's time_utc. Month and year steps follow the
//   calendar from `start`; a count of any size up to 2147483647 is accepted.
//   When truncated, an enrichment notice names the instant the rows end at and the
//   `start` to resume from — one step past it, since Horizons' START_TIME is inclusive
//   of the first output row — so pages concatenate without a repeated sample. Widening
//   `step` is never the advice: it discards samples the original range asked for.
```

Horizons solar flags `*`, `C`, `N`, `A` and blank run from daylight through dark. The lunar
flag is `m` above the horizon and blank below. Target event markers `r`, `e`, `t` and `s`
replace it. For those rows estimate the topocentric Moon’s upper limb with 34′ of refraction
and, for positive elevations, horizon dip `acos(6371 / (6371 + elevation_km))`. Unknown flags
and unavailable lunar quantities remain null.

**Close approaches** (`astronomy_find_close_approaches`)

The response echoes UTC `start`, `stop`, `max_distance_au`, the optional normalized
`designation`, `sort`, `limit` and zero-based `offset`. Sort by `date` (default), `distance`
or `size` (ascending H, a proxy with missing H first). Pages default to 20, clamp at 1,000
with a notice and carry `next_offset` only when more remain. Enrichment supplies `totalCount`
and distinguishes no matches from an exhausted page. An empty page cannot verify a supplied name.

```ts
// approaches[]:
{
  designation: string;
  full_name: string;
  ephemeris_designation: string;
  time_utc: string;
  time_uncertainty: string; // JPL three-sigma uncertainty, possibly an upper bound
  distance_au: number;
  distance_lunar: number; // units of 384,400 km
  distance_min_au: number;
  distance_max_au: number;
  relative_velocity_km_s: number;
  absolute_magnitude: number | null;
  diameter_km: number | null;
}
```

CAD uses TDB. Convert inclusive UTC bounds to TDB seconds and convert the unrounded
Julian date back before rounding to the nearest UTC minute. Use the last known leap-second
offset for future dates and approximate UTC with modeled UT1 before 1972.

**SatellitePass** (element of `astronomy_get_satellite_passes` output array):

```ts
{
  rise_utc: string;            // pass AOS (acquisition of signal) — when satellite rises above horizon
  peak_utc: string;            // maximum elevation during pass (highest sample of a 30 s scan)
  set_utc: string;             // pass LOS (loss of signal); rise and set are within 1 s of the true crossings
  rise_local?: string; peak_local?: string; set_local?: string;  // iff timezone supplied
  peak_altitude_degrees: number;  // maximum elevation angle
  rise_azimuth_degrees: number;   // azimuth at AOS
  set_azimuth_degrees: number;    // azimuth at LOS
  peak_azimuth_degrees: number;
  duration_seconds: number;
  sunlit: boolean;             // sunlit at the peak instant; false on a pass seen only before it enters
                               // Earth's shadow or after it leaves — the visible_* fields say when
  // The stretch seen by the naked eye (above the horizon, sunlit, Sun below −6°). A pass is returned
  // only when this stretch reaches 10° elevation, wherever in the pass it falls.
  visible_start_utc: string;   // = rise_utc when visible from the rise; else within 1 s of leaving shadow / the sky darkening
  visible_end_utc: string;     // = set_utc when visible until the set; else within 1 s of entering shadow / the sky brightening
  visible_start_local?: string; visible_end_local?: string;  // iff timezone supplied
  visible_start_altitude_degrees: number;  // 0 when the stretch starts at the rise
  visible_end_altitude_degrees: number;    // 0 when it ends at the set
  visible_start_azimuth_degrees: number;
  visible_end_azimuth_degrees: number;
}
// envelope:
{
  norad_id: number;
  satellite_name?: string;       // the element set's OBJECT_NAME
  element_set_epoch_utc: string; // OMM EPOCH with original fractional precision, including empty results. Accuracy generally falls with distance from epoch, particularly under drag or maneuvers.
  resolved_from_name?: string;   // iff the request supplied `name` instead of `norad_id`
  passes: SatellitePass[];
}
// enrichment: { totalCount: number; notice?: string }
//   For more than 10 days (ceiling 30), the notice gives the next start and days
//   or explains why the epoch window prevents continuation. A pass rising in the
//   window or up to 30 s before start is reported through its set.
```

There is no opaque server-minted identifier anywhere. Every input an agent supplies — a body
name, a NORAD ID, a Horizons designation, a lat/lon — is either a closed enum or a
human-known value, so no "how do I obtain this ID" gap exists for the core. The three
extensions take external IDs whose *format* is constrained and whose *source* is named in the
description (NORAD ID from CelesTrak/Heavens-Above; Horizons designation from JPL's
small-body database).

## Services

| Service | Wraps / owns | Key methods | Used by |
|---|---|---|---|
| `EphemerisService` | `astronomy-engine` (in-process, no network) + the bundled bright-star catalog | `position(target, observer, time)`, `riseSetSearch(target, observer, start, count, timezone?)`, `moonPhase(time)`, `findEvents(event, opts)`, `listVisible(observer, time, opts)`, `resolveTarget(input)` — a body, catalog star or fixed J2000 direction | all five core tools |
| `HorizonsService` *(gated)* | JPL Horizons HTTP API (`ssd.jpl.nasa.gov/api/horizons.api`, keyless) | `ephemeris(designation, observer, start, stop, step)` | `astronomy_get_ephemeris` |
| `closeApproaches` *(gated)* | JPL CAD (`ssd-api.jpl.nasa.gov/cad.api`, keyless) | `closeApproaches(query, timeoutMs, ctx)` | `astronomy_find_close_approaches` |
| `SatelliteService` *(gated)* | CelesTrak GP/OMM JSON fetch (`celestrak.org`, keyless) + SGP4 propagation via `satellite.js` (in-process) | `fetchElementSet(noradId)`, `resolveByName(name)`, `predictPasses(elements, observer, days, start)` | `astronomy_get_satellite_passes` |

- **`EphemerisService`** is the heart and a *server-as-service* — there is no upstream to
  retry; it's pure computation over `astronomy-engine` plus a static catalog. Owns unit
  normalization (radians/sidereal-hours → degrees/hours), the angular-diameter computation
  (from `dist` + a body-radius table), the `phase_name` / `visibility_note` derivations, and
  the synchronous `DefineStar` slots (eight shared by all calls). Catalog data loads once.
  Initialize in `setup()` and access via `getEphemerisService()`.
- **JPL** shares a process-wide FIFO queue across Horizons and CAD. Each attempt takes
  one slot through body consumption and sends the package version and repository in
  `User-Agent`. Wait at most 30 s per turn, with a 60 s deadline across attempts and
  backoff. The HTTP timeout starts at dispatch. Preserve cancellation and `pacer_shed`.
  Teardown disposes the pacer.
- **CelesTrak** retries independently. Its process-local TTL map caches element sets by
  NORAD ID for two hours by default to respect refetch guidance. An upstream failure
  never substitutes offline core results.

**No DataCanvas.** Horizons pages by scheduled instant and CAD pages by offset. Callers
can retrieve successive pages without a persistent workspace or a `CANVAS_PROVIDER_TYPE`
dependency.

## Config

`src/config/server-config.ts` — a lazy-parsed Zod schema (`parseEnvConfig`), separate from
framework config. The core needs no configuration at all; every var below is optional.

| Env Var | Required | Default | Purpose |
|---|---|---|---|
| `ASTRONOMY_ENABLE_HORIZONS` | no | `false` | Register both `astronomy_get_ephemeris` and `astronomy_find_close_approaches`. |
| `ASTRONOMY_ENABLE_SATELLITES` | no | `false` | Gate the `astronomy_get_satellite_passes` tool. `z.stringbool()`. |
| `ASTRONOMY_HORIZONS_BASE_URL` | no | `https://ssd.jpl.nasa.gov/api/horizons.api` | Override the JPL Horizons endpoint only. CAD keeps its own endpoint. |
| `ASTRONOMY_CELESTRAK_BASE_URL` | no | `https://celestrak.org/NORAD/elements/gp.php` | Override the CelesTrak GP endpoint. |
| `ASTRONOMY_DEFAULT_TIMEZONE` | no | *(unset)* | Optional fallback IANA tz when a tool call omits `timezone`. Unset = UTC-only output. |
| `ASTRONOMY_REQUEST_TIMEOUT_MS` | no | `15000` | HTTP timeout (ms) for JPL and CelesTrak requests. `z.coerce.number().default(15000)`. |
| `ASTRONOMY_TLE_CACHE_TTL_MS` | no | `7200000` | In-process element-set cache TTL (ms). Default 2 hours — respects CelesTrak's guidance not to refetch the same object more than ~once/2h. `z.coerce.number().default(7200000)`. |

Use `z.stringbool()` for the boolean gates, never `z.coerce.boolean()` (`Boolean("false")`
is `true`). The three extension tools are conditionally pushed into the `createApp({ tools })`
array based on the gate values, so a default deployment exposes exactly the five keyless core
tools. All three network tools are keyless.

## Implementation Order

Each step is independently buildable and testable.

1. **Config + server identity.** `server-config.ts` with the gate schema. Set
   `createApp({ name: 'astronomy-mcp-server', title: 'astronomy-mcp-server', websiteUrl,
   description, instructions })`. Remove the echo definitions. Add `astronomy-engine` as a
   dependency.
2. **`EphemerisService`** — the core compute layer: body-name mapping, unit normalization,
   the body-radius table, angular-diameter + `phase_name` + `visibility_note` helpers, and
   `DefineStar` slot management + bright-star catalog loader. Golden-file tests against known
   events (2024-04-08 total solar eclipse, a known full-moon timestamp) anchor this — it's
   the determinism payoff. Build and test this before any tool.
3. **`astronomy_get_sky_position`** — exercises position + magnitude + constellation end to
   end; the simplest tool over the service.
4. **`astronomy_get_moon_phase`** — phase + quarters; small and self-contained.
5. **`astronomy_get_rise_set`** — rise/set/transit + Sun twilight; handles the
   circumpolar/never-sets `null` cases.
6. **`astronomy_find_events`** — the `event`-enum dispatcher; one branch at a time
   (seasons → quarters → eclipses → opposition/conjunction/elongation → apsis).
7. **`astronomy_list_visible`** — composes the service over every body; the flagship.
   Depends on steps 2–3.
8. **`astronomy://body/{body}` resource** + **`astronomy_stargazing_plan` prompt.**
9. **Extensions (gated):** JPL CAD → `astronomy_find_close_approaches` and `HorizonsService` → `astronomy_get_ephemeris`, then
   `SatelliteService` (+ `satellite.js` dep) → `astronomy_get_satellite_passes`. Last
   because they add the only network surface and a runtime dependency; the core ships
   without them.
10. **Polish:** `devcheck`, field-test, `tool-defs-analysis`, security-pass, docs/meta.

## Workflow Analysis

The core tools are mostly single-call; the cross-tool dependencies surface in the flagship
workflows and the JPL and satellite extensions.

**1. "What's visible tonight from Seattle?"** (the flagship, one server call after geocoding)

| # | Call | Purpose | Notes |
|---|---|---|---|
| 0 | `openstreetmap_search_places("Seattle")` *(other server)* | place name → lat/lon | the server does NOT geocode |
| 1 | `astronomy_list_visible(lat, lon, time)` | Filter by minimum altitude, rank and annotate each body | Calls `EphemerisService.position()` per body and computes the sky condition from the Sun's altitude |

`astronomy_list_visible` is deliberately a one-call workflow tool: the agent supplies
coordinates and gets a ranked, annotated, condition-gated answer without chaining.

**2. "Is the April 2024 eclipse visible from my house, and when?"**

| # | Call | Purpose |
|---|---|---|
| 1 | `astronomy_find_events(event="solar_eclipse", start="2024-01-01", latitude, longitude)` | searches forward; because an observer is supplied, returns local circumstances (partial/total? contact times, the Sun's altitude and azimuth at each, visible at any contact?) |

The `event` enum plus the presence of an observer pick the path: a solar eclipse with an
observer goes through `SearchLocalSolarEclipse`, without one through
`SearchGlobalSolarEclipse` ("when is the next total eclipse, and where?"); a lunar eclipse is
geocentric either way and gains per-contact Moon altitudes and azimuths with an observer.
Meteor showers also accept a site for radiant and solar altitude. Other events ignore it.

**3. "When does the sun set tonight and when is it astronomically dark?"**

| # | Call | Purpose |
|---|---|---|
| 1 | `astronomy_get_rise_set(body="sun", lat, lon, start=today)` | rise/set/transit + the three twilight pairs in one record |

Single call — twilight is bundled into the Sun branch rather than a separate tool, matching
the idea's "when does the sun set and when is it truly dark" framing.

**4. "Plan stargazing from a dark-sky park this weekend"** (cross-server, the prompt's chain)

| # | Call | Purpose |
|---|---|---|
| 1 | `national-parks` *(other server)* | dark-sky park → coordinates |
| 2 | `astronomy_get_rise_set(body="sun", …)` | astronomical-dark window |
| 3 | `astronomy_get_moon_phase(date)` | how bright is the moon? (washes out faint objects) |
| 4 | `astronomy_get_rise_set(body="moon", …)` | is the moon above the horizon during that window? (phase is geocentric and cannot say) |
| 5 | `astronomy_list_visible(lat, lon, time=after dusk)` | what's up once it's dark |
| 6 | `astronomy_find_events(event="meteor_shower", lat, lon, start=four weeks before, count=5)` | showers whose activity window covers the night |
| 7 | `open-meteo` / `nws` *(other server)* | cloud cover + transparency for "good seeing?" |

`astronomy_stargazing_plan` ships this chain as a prompt template.

**5. "When is the ISS visible overhead?"**

| # | Call | Purpose |
|---|---|---|
| 1 | `SatelliteService.fetchElementSet(25544)` | CelesTrak GP query (`CATNR=`, `FORMAT=JSON`) → current OMM element set (cached ≤2h). `resolveByName("ISS (ZARYA)")` reaches the same element set through a `NAME=` query, in one round trip; `resolveByName("ISS")` hits the alias table and takes the `CATNR=25544` path |
| 2 | SGP4 propagation over `days` | step the orbit, find above-horizon intervals |
| 3 | sun-position and shadow check per sample *(in-process, `EphemerisService`)* | keep passes whose visible stretch (sunlit satellite, Sun below −6°) reaches 10° ("visible"), and return that stretch |

NORAD ID is the join key the agent supplies; the description names where to get it. The
visibility filter reuses the core sun-altitude logic, so the extension depends on the core
service.

**6. "Which asteroids and comets pass near Earth, and can I see them?"**

Search `astronomy_find_close_approaches` with a window and distance. CAD uses `neo=false`
for all objects or `des` alone for one. Keep the resolved dates and filters when paging.
Pass each `ephemeris_designation` (including any fragment suffix) as `designation` to
`astronomy_get_ephemeris`. Compare altitude, sky condition, Moon interference and
magnitude at the site around the encounter. For a fixed chart direction only, use a row’s
`ra_hours` and `dec_degrees` with the core position or rise/set tool. The same pair takes
a meteor radiant’s `radiant_ra_hours` and `radiant_dec_degrees`.

## Design Decisions

- **The five core tools run offline.** They remain portable to Cloudflare Workers.
  Both gates default to off so neither JPL nor CelesTrak is required.
- **`astronomy_find_events` consolidates ten event classes under one `event` enum** rather
  than ten event-specific tools — mode consolidation per the design skill. Eclipses and meteor
  showers are the classes an observer location changes (local circumstances); the enum routes
  them through the observer-aware path and the rest through the geocentric path within one handler.
- **The observer is optional for both eclipse classes.** Without one, a solar eclipse answers
  "when is the next total eclipse, and where?" from the global search; requiring an observer
  left that question unanswerable. A lunar eclipse's contact times are geocentric either way,
  so an observer only adds local circumstances rather than changing the search.
- **Eclipses are selected by peak at or after `start`.** Contacts may precede `start`, so a
  search during an eclipse still returns it while its peak lies ahead.
- **One visibility rule for both eclipse classes: the eclipsed body above the horizon at any
  contact**, with the per-contact altitude alongside. A peak-only check reported an eclipse
  observable for most of an hour before sunset as not visible. Because the local solar search
  already drops eclipses with the Sun down at both first and last contact, a solar result
  with an observer is always visible; `contact_altitudes_degrees` carries the detail that
  tells a sunset eclipse from a midday one.
- **Searches stop at the end of the supported span.** `resolveTime()` rejects a start past
  2100, so returning a later event would hand back a date the tool would refuse as input. A
  list cut short by the span carries a notice so it is not read as the complete answer.
- **Closed `body` enum, not a free string.** Maps to `astronomy-engine`'s `Body` enum;
  invalid bodies fail at schema validation (JSON-Schema `enum`), not at runtime. Named bright
  stars ride a separate `star`/`include_stars` path backed by the bundled catalog +
  `DefineStar`, because the engine exposes only 8 user-star slots — folding thousands of
  stars into the body enum would be wrong.
- **Magnitude + a one-line visibility note make the output agent-useful.** Raw RA/Dec is
  correct but inert; attaching apparent magnitude, above/below-horizon, and a human note
  ("Venus, mag −4.1, 12° above the W horizon") is what lets an agent answer the real
  question. The service computes these, not the agent.
- **Bundle a 32-star bright-star catalog as an in-source table (`star-catalog.ts`).**
  No upstream, fits the offline ethos, and lets `list_visible`, `get_sky_position`, and
  `get_rise_set` answer for named stars via `DefineStar`.
- **Both UTC and observer-local time in output; the server does not geocode and does not
  guess the timezone.** Caller supplies `timezone` (IANA), or derives it upstream via
  `reference-data` / `openstreetmap`. Keeps the server a pure compute surface and avoids
  bundling a tz-geometry database. `ASTRONOMY_DEFAULT_TIMEZONE` is an optional deployment
  convenience, not a substitute.
- **`EphemerisService` is server-as-service** — no retry/backoff layer (nothing to retry),
  no `ctx.state`. Only the network extensions need timeouts and retries.
- **Default elevation 0 m; topocentric (parallax-corrected) positions by default.** Matches
  the amateur-astronomer expectation ("where will I actually see it") over geocentric. Uses
  `Equator(..., ofdate=true, aberration=true)` + refraction-corrected `Horizon(...)`.
- **Angular diameter is computed, not primitive.** `astronomy-engine` has no direct
  angular-diameter call, so the service derives it from the returned `distance_au` and a
  body-radius table. Planetary diameters use equatorial widths excluding rings. The body
  card keeps mean radii and point sources have null diameters.
- **One resource, one prompt, kept minimal.** The body reference card is the only genuinely
  URI-addressable, read-only, injectable datum; the stargazing prompt is the only recurring
  multi-step pattern worth templating. Everything else is query-shaped and belongs in tools.

## Error Contract

Every tool and the one resource ship a typed contract (`errors: [{ reason, code, when,
recovery }]`, thrown via `ctx.fail`), so a failure names its own next move instead of
relying on the framework's auto-classification. Baseline errors (timeout, serialization,
generic validation) bubble undeclared.

The five core tools and satellite passes share time and timezone validation. Horizons
and CAD use their own date bounds. Shared target and queue errors apply as marked.

| Tool | reason | code | when |
|---|---|---|---|
| `astronomy_get_sky_position` | `invalid_time` | `InvalidParams` | `time` is not a strict ISO 8601 instant, or names a calendar date that does not exist (`2026-02-30`). Recovery: pass an ISO 8601 UTC instant with a real calendar date. |
| `astronomy_get_sky_position` | `time_out_of_range` | `InvalidParams` | Requested instant is outside `astronomy-engine`'s high-accuracy span (≈1900–2100). Recovery: use a date between 1900 and 2100. |
| `astronomy_get_sky_position` | `invalid_timezone` | `InvalidParams` | `timezone` is not an IANA zone this runtime knows. Recovery: pass a zone like `America/Los_Angeles` or `UTC`. |
| `astronomy_get_sky_position` | `star_not_found` | `NotFound` | `star` supplied but the name is not in the bundled catalog. The message and `data.catalog_stars` list every catalog star. Recovery: pick one of those by common name or Bayer designation (e.g. "Sirius", "Alpha CMa", "α Canis Majoris"). |
| `astronomy_get_sky_position` | `body_required` | `InvalidParams` | Supply a body, star or fixed J2000 pair. |
| `astronomy_get_sky_position`, `astronomy_get_rise_set` | `conflicting_target` | `InvalidParams` | Remove the body or nonblank star when supplying coordinates. |
| `astronomy_get_sky_position`, `astronomy_get_rise_set` | `incomplete_coordinates` | `InvalidParams` | Supply both `ra_hours` and `dec_degrees`. |
| `astronomy_get_sky_position`, `astronomy_list_visible`, `astronomy_find_events`, `astronomy_get_satellite_passes` | `invalid_elevation` | `InvalidParams` | A site in use has elevation outside −500 to 100,000 meters. Check units. |
| `astronomy_get_rise_set` | `invalid_time` | `InvalidParams` | As above, on `start`. |
| `astronomy_get_rise_set` | `time_out_of_range` | `InvalidParams` | As above, on the requested start instant. |
| `astronomy_get_rise_set` | `invalid_timezone` | `InvalidParams` | As above. |
| `astronomy_get_rise_set` | `invalid_horizon` | `InvalidParams` | The reference terrain elevation is outside the atmosphere model’s −500 to 100,000 m range, or the height combination gives an undefined horizon dip. Check the observer’s elevation above sea level and vertical clearance above the reference terrain. |
| `astronomy_get_rise_set` | `star_not_found` | `NotFound` | As on `astronomy_get_sky_position`, with the same recovery. |
| `astronomy_get_rise_set` | `body_required` | `InvalidParams` | As on `astronomy_get_sky_position`. |
| `astronomy_get_moon_phase` | `invalid_time` | `InvalidParams` | As above, on `time`. |
| `astronomy_get_moon_phase` | `time_out_of_range` | `InvalidParams` | As above. |
| `astronomy_get_moon_phase` | `invalid_timezone` | `InvalidParams` | As above. |
| `astronomy_find_events` | `invalid_time` | `InvalidParams` | As above, on `start`. |
| `astronomy_find_events` | `time_out_of_range` | `InvalidParams` | As above, on the requested start instant. |
| `astronomy_find_events` | `invalid_timezone` | `InvalidParams` | As above. |
| `astronomy_find_events` | `incomplete_observer` | `InvalidParams` | `event` is `solar_eclipse`, `lunar_eclipse`, or `meteor_shower` and exactly one of `latitude` and `longitude` was supplied. Recovery: supply both for local circumstances, or neither to search without an observer. Other events ignore a location, so a lone coordinate there passes. |
| `astronomy_find_events` | `shower_not_found` | `NotFound` | `shower` names none of the nine showers in the bundled table. Thrown by `EphemerisService`; the message lists the table. Recovery: pick a shower from that table by its IMO code or name (e.g. `"GEM"`, `"Geminids"`, `"eta Aquariids"`). A shower outside the table cannot be searched. |
| `astronomy_find_events` | `body_required` | `InvalidParams` | `event` is one of `opposition`, `conjunction`, `max_elongation`, or `perigee_apogee` but `body` is not supplied. Recovery: add the target body (e.g. `"mars"`) and retry. |
| `astronomy_find_events` | `body_not_supported` | `InvalidParams` | The body has no such event — `opposition` for the Sun, Moon, Earth, or an inner planet; `conjunction` without `body2` for the Sun, Moon, or Earth; `max_elongation` for anything but mercury or venus; `perigee_apogee` for the Sun. |
| `astronomy_find_events` | `invalid_body_pair` | `InvalidParams` | `body2` was supplied with an event other than `conjunction`, names the same body as `body`, or is paired with a `body` of `sun` or `earth`. Thrown by `EphemerisService`. Recovery: `body2` applies only to event `"conjunction"` and pairs two different bodies among the Moon and the planets (mercury through pluto). For a planet's conjunction with the Sun, pass the planet as `body` and omit `body2`; for the Moon's, search `moon_quarter` for the new moon. |
| `astronomy_list_visible` | `invalid_time` | `InvalidParams` | As above, on `time`. |
| `astronomy_list_visible` | `time_out_of_range` | `InvalidParams` | As above. |
| `astronomy_list_visible` | `invalid_timezone` | `InvalidParams` | As above. |
| `astronomy_get_ephemeris` | `invalid_time` | `InvalidParams` | The start or stop timestamp is not a parseable ISO 8601 instant, names a calendar date that does not exist (e.g. 2026-02-30), or falls outside years 0100 through 9999, the calendar years JPL Horizons reads. Recovery: pass start and stop as ISO 8601 UTC timestamps naming real calendar dates in years 0100 through 9999, e.g. 2024-01-01T00:00:00Z, then retry. |
| `astronomy_get_ephemeris` | `invalid_time_range` | `InvalidParams` | The resolved stop instant is before the resolved start instant. Recovery: pass a stop at or after start — equal for a single instant — or omit stop for a 24-hour span, then retry. |
| `astronomy_get_ephemeris` | `incomplete_observer` | `InvalidParams` | Exactly one of `latitude` and `longitude` was supplied. Recovery: supply both for a topocentric ephemeris, or neither for a geocentric one. |
| `astronomy_get_ephemeris` | `invalid_elevation` | `InvalidParams` | An observer (latitude and longitude) was supplied with an elevation of -20000 m or less, or 40000000 m or more — outside the observer altitudes JPL Horizons accepts. Recovery: pass elevation in meters greater than -20000 and less than 40000000, or omit latitude and longitude for a geocentric ephemeris, which ignores elevation. |
| `astronomy_get_ephemeris` | `invalid_step` | `InvalidParams` | The step is not a positive count followed by a unit of `m`, `h`, `d`, `mo`, or `y`, its count is past 2147483647, or Horizons reports it longer than the span of data it holds for the target. Recovery: pass step as a count up to 2147483647 plus `m`, `h`, `d`, `mo`, or `y` — for example `"10m"`, `"1h"`, or `"1d"` — and shorter than the span of data Horizons holds for the target, then retry. |
| `astronomy_get_ephemeris` | `time_out_of_range` | `InvalidParams` | The requested span falls outside the target's Horizons data span. The message names the bound Horizons reported, e.g. after A.D. 2599-DEC-31 for Mars. Thrown by `HorizonsService`. Recovery: move start and stop inside the target's Horizons data span — the message names the bound the request crossed — then retry. |
| `astronomy_get_ephemeris` | `invalid_timezone` | `InvalidParams` | Use a recognized IANA zone, with or without a site. |
| `astronomy_get_ephemeris` | `body_not_found` | `NotFound` | No match, nonexistent record, conflicting catalog name, or a command containing an apostrophe or non-printable/non-ASCII character after normalization. Check the number at ssd.jpl.nasa.gov/tools/sbdb_lookup.html. |
| `astronomy_get_ephemeris` | `ambiguous_designation` | `InvalidParams` | Multiple matches, e.g. `Mars` or `Halley`. Choose a bare major-body ID (`499`), a listed small-body record with a trailing semicolon or a more specific command. Show up to 20 with omissions disclosed. For a longer small-body list prioritize asteroids, then newest comet epochs with higher record numbers first on ties. |
| `astronomy_get_ephemeris` | `observer_is_target` | `InvalidParams` | The designation resolves to Earth (e.g. `"399"`), the body every request here observes from. Thrown by `HorizonsService`. Recovery: choose a target other than Earth: this tool observes from Earth, geocentric or from the supplied latitude and longitude, and Horizons computes no ephemeris of the observer's own body. |
| `astronomy_get_ephemeris` | `request_rejected` | `InvalidParams` | JPL Horizons refused a request parameter value with HTTP 400 or a recognized HTTP 200 designation refusal (missing operator, value or epoch) — the same answer on every attempt. The message names the input that parameter carries. Thrown by `HorizonsService`. Recovery: do not retry unchanged; correct the named input (the designation as a record-resolving form such as `"433;"`, or the start, stop, step, or observer coordinates). |
| `astronomy_get_ephemeris` | `output_length_exceeded` | `InvalidParams` | Horizons refused the actual or projected output length. Lower `limit` or shorten the time span. |
| `astronomy_get_ephemeris` | `horizons_unavailable` | `ServiceUnavailable` | Horizons API failed after retries. Retryable. |
| Both JPL tools | `pacer_shed` | `RateLimited` | Queue wait expired. Retry after `retryAfter` seconds. |
| `astronomy_find_close_approaches` | `invalid_time` | `InvalidParams` | Use real ISO dates in years 0001–9999. |
| `astronomy_find_close_approaches` | `invalid_time_range` | `InvalidParams` | Choose a stop at or after the start. |
| `astronomy_find_close_approaches` | `body_not_found` | `NotFound` | Unknown or invalid designation or conflicting name. Use a number or provisional designation. |
| `astronomy_find_close_approaches` | `request_rejected` | `InvalidParams` | Other CAD 400 refusal. Check dates, distance and designation. |
| `astronomy_find_close_approaches` | `cad_unavailable` | `ServiceUnavailable` | Unavailable or unreadable CAD response. Retryable. |
| `astronomy_get_satellite_passes` | `invalid_time` | `InvalidParams` | As above, on `start`. |
| `astronomy_get_satellite_passes` | `time_out_of_range` | `InvalidParams` | The start instant falls outside the years 1900–2100, or more than about a month from the epoch of the current element set — checked on the epoch distance itself, since SGP4 keeps returning positions well past the point where the mean elements describe the orbit. Recovery: an element set describes the orbit for weeks either side of its epoch — request a start within about a month of today. |
| `astronomy_get_satellite_passes` | `invalid_timezone` | `InvalidParams` | As above. |
| `astronomy_get_satellite_passes` | `invalid_target` | `InvalidParams` | Neither `norad_id` nor `name` was supplied, or both were. Recovery: supply exactly one. Rejected before any CelesTrak request. |
| `astronomy_get_satellite_passes` | `tle_not_found` | `NotFound` | CelesTrak has no current element set for the NORAD ID. Recovery: verify the catalog number at celestrak.org; the object may have decayed. |
| `astronomy_get_satellite_passes` | `satellite_name_not_found` | `NotFound` | No current CelesTrak object has a name containing the `name` value. Recovery: check the spelling, try a shorter distinctive substring, or look it up at celestrak.org. |
| `astronomy_get_satellite_passes` | `ambiguous_satellite_name` | `InvalidParams` | The `name` value matches more than one current object and none of them carries it as their whole name. The error names the match count and lists the matching objects with their catalog numbers, capped when there are more than the list holds. A capped list carries a hint leading with narrowing instead of with the list, since the wanted object need not be among the ones shown. Recovery: re-call with `norad_id` set to one of the listed candidates, or supply a longer, more specific name. |
| `astronomy_get_satellite_passes` | `object_decayed` | `NotFound` | A current element set will not propagate to a window near its own epoch — the signature of an object that has reentered. |
| `astronomy_get_satellite_passes` | `celestrak_unavailable` | `ServiceUnavailable` | The element-set fetch failed after retries, or returned a body that is not JSON at all. Retryable. |
| `astronomy_get_satellite_passes` | `malformed_element_set` | `SerializationError` | CelesTrak answered with parsable JSON whose GP record does not carry the fields an OMM element set requires — a permanent property of that record, not the transient outage above. Not retryable: the same request returns the same record. The message names the subject and the fields that did not validate. Recovery: request a different object, and report the element set to celestrak.org. |
| `astronomy://body/{body}` | `unknown_body` | `NotFound` | The `{body}` segment is not one of the supported solar-system bodies. Recovery: use one of `sun`, `moon`, `mercury` … `pluto`. |

Two cross-cutting validation gates: (1) `astronomy_find_events` `incomplete_observer` — an
eclipse or meteor shower given only one coordinate fails fast rather than silently answering
the observer-free question when the caller reached for local circumstances; (2) `astronomy_find_events`
`body_required` — body-specific events (`opposition`, `conjunction`, `max_elongation`,
`perigee_apogee`) require a `body` and fail fast with a clear recovery hint naming the valid
values.

**No `no_event_in_window` reason.** A circumpolar or never-rising body is a fact the agent
needs, not a failure: `astronomy_get_rise_set` returns `null` rise/set fields with an
explanatory `note` instead of throwing. The same holds for an empty `astronomy_list_visible`
result — nothing above the horizon is an answer — and for an `astronomy_find_events` search
that reaches the end of 2100 before finding `count` occurrences, which returns what it found
(possibly nothing) with a `notice` naming how many of the requested events came back.

**Impossible calendar dates are rejected, not normalized.** `new Date(value)` rolls a
day-of-month that does not exist forward into the next month (`2026-02-30` → `2026-03-02`),
which answers a different instant than the caller asked for. `parseIsoInstant()`
(`src/services/ephemeris/iso-time.ts`) validates the written calendar date — with the full
proleptic-Gregorian leap rule, so `2000-02-29` is accepted and `2100-02-29` is not — and is
shared by `resolveTime()` and by `astronomy_get_ephemeris`'s own `start`/`stop` guards. It
also drops `Date`'s undocumented fallback grammars (`"August 11, 2026"`, RFC 2822), while
leaving the accepted epoch range to the caller: the in-process engine restricts it to
1900–2100, while the ephemeris tool accepts years 0100 through 9999, the years Horizons reads.

**A zoneless timestamp means UTC, not the host zone.** `new Date('2026-06-30T12:00:00')`
reads a timestamp carrying no zone designator in the running process's zone, so the same
request resolved to a different instant on every differently-configured deployment — under
`TZ=America/Los_Angeles` that value became `2026-06-30T19:00:00Z`. Every time field on this
server documents itself as ISO 8601 UTC, so UTC is what a zoneless value has to mean;
`parseIsoInstant()` anchors one by appending `Z`. A date with no time of day is already UTC
by specification, and an explicit `Z` or numeric offset is left exactly as written. The
decision was interpretation rather than rejection because the documented contract already
said UTC and the hosted deployment already runs UTC — so anchoring changes nothing there,
while rejection would have withdrawn inputs that were being answered correctly.

`astronomy_get_ephemeris` needed the same fix in two places of its own: its default-`stop`
computation and its range-order guard each re-parsed the caller's string with a bare
`new Date(...)`, so a zoneless `start` produced a `STOP_TIME` that moved with the
deployment. Both now derive from the parsed instants.

**Horizons receives the parsed instant, never the caller's string.** Horizons cannot read a
numeric UTC offset — `2026-10-01T00:00:00-05:00` comes back `Cannot interpret date` — so
forwarding the raw `start`/`stop` failed a valid request, and the unmatched-designation
check then misread that refusal as `body_not_found`. `START_TIME` and `STOP_TIME` are now
the `toISOString()` of the instants `parseIsoInstant()` returned, and `Cannot interpret`
is no longer a designation-miss signature.

**A date outside the target's Horizons span is a time error, not a miss.** Each target's data
covers a finite span (Mars ends after A.D. 2599-DEC-31, and the Hubble Space Telescope
starts at its 1990 launch). Outside it, Horizons answers `No ephemeris for target "<name>"
(prior to|after) A.D. <date>`. The miss check used to count `No ephemeris` as a designation
miss, so the recovery told the caller to change a valid designation. That line now raises
`time_out_of_range` with Horizons' bound quoted in the message. Apart from
years 0100 through 9999, which Horizons cannot read, the tool applies no span of its own,
because the bound varies by target and only Horizons knows it.

**Check the Horizons target.** Explicit commands containing `;` or `=` pass through.
Translate catalog forms before checking the command for apostrophes and printable ASCII.
For example, `433 Eros` becomes `433;`, `2867 Šteins` becomes `2867;`, `1P/Halley` becomes
`DES=1P;CAP;NOFRAG` and `3I/ATLAS` becomes `DES=3I;`. Verify the supplied name against
the resolved record. Use `DES=73P;CAP;NOFRAG` to exclude fragments of 73P. A bare
`Eros` resolves to Kerberos (904), a moon of Pluto. Use `Eros;` for small bodies.
Read `target_name` from the response header alongside the original `designation`.

**Well-known satellite names go through a fixed alias table.** CelesTrak's `NAME=` substring
search cannot reach the objects people ask about most by their everyday names: "ISS" matches
over a dozen objects, "Hubble" matches unrelated cubesats (the telescope is catalogued as
`HST`), and no catalog name contains "Tiangong". A small table maps those names to 25544,
20580, and 48274 before any `NAME=` query; every other name keeps the substring path. A
fuzzy match was rejected because nothing in the catalog bridges "Hubble" to "HST".

**A satellite pass that rises in the window is followed to its set.** The scan used to stop
at the window's last step, so a pass still up at that moment was never recorded, and a
window holding only that pass came back as "nothing visible". The scan now keeps stepping while a pass is open,
bounded to one orbital period. A pass already underway at `start` stays omitted, since its
rise lies outside the window — unless it rose within the 30 s before `start`, which the scan's
first step covers.

**A cycle never reports a set before its own rise.** `astronomy_get_rise_set` searched for
the next rise and the next set independently, both forward from the cursor, so a call made
while the body was up paired tonight's set with tomorrow's rise — a cycle whose set preceded
its rise by hours. The interval in progress is reported instead, as a partial cycle whose
`rise` is null (that rise precedes the search) carrying the imminent `set`. Beginning at the
next complete cycle would also have been chronologically tidy, but it would quietly drop
tonight's set, which is the event a caller asking during the day most needs. Two related
defects fell out of the same code path: the cursor advanced a full day past the cycle's
rise, overshooting the next day's set for any body that rises earlier each day and dropping
a whole cycle from a multi-`count` call; and the Sun's twilight pair was searched from that
resume cursor, which sits between sunset and dusk, so each cycle carried the previous
evening's twilight. The cursor now resumes just past the cycle's set, and the twilight is
anchored to the cycle's own rise.

**A cycle's twilight is the night after its set.** Each pair holds that evening's dusk and
the following morning's dawn, so the dawn listed beside a sunrise is a day later than it.
That pairing answers "when is it dark tonight", the question the stargazing workflow asks,
so it is documented on every twilight field rather than changed. The dawn before a given
sunrise is the previous cycle's. A search that starts between sunset and sunrise has no previous
cycle to read it from, so the night under way comes back as `night_in_progress` instead (dusks
that precede `start` included). Each pair is searched only within its own night, up to the next
cycle's sunrise (its culmination when it has none), so a crossing absent from that night is null
rather than the next night's crossing.

**One cycle is one of the body's days.** Near the poles a day the body neither rises nor sets on
is a cycle of its own, anchored on its culmination, and a rise or set falling past that day's
lower culmination belongs to the next day. Stepping a fixed 24 hours from the cursor drifted
against the culminations, repeating some and skipping others, and the two-day crossing window
let one cycle swallow the polar day between two crossings; a cycle with no set now resumes just
past its lower culmination. A Sun cycle with no set carries the night after its culmination. A
Sun search starting after the culmination of a polar-night day, or after the last sunset before
one, opens with the rest of that day (rise, set, and transit null) carrying that night:
the first cycle owns that night, so `night_in_progress` is absent. When the first cycle's day
begins after `start`, `night_in_progress` carries the preceding night even without a sunset.
It begins at the previous culmination unless a later sunset exists, and ends at the first day's
sunrise or culmination. This keeps a stale sunset before an intervening polar day from anchoring
the wrong night, while retaining twilight earlier than `start`.

**A continuation call repeats the last night in `night_in_progress`.** The cap notice's `start`
is one second past the last cycle's set, so the next call starts at night and reports that night
as in progress, while its `events` pick up with no overlap. Suppressing it near a set would also
drop the night for a caller who genuinely starts just after sunset, so it is documented instead.

**A `count` past the per-call cap is served in part, not rejected.** Rise/set serves 31 cycles
per call (ceiling 366), `astronomy_find_events` 20 (ceiling 200), and satellite passes 10 days
(ceiling 30). The notice gives the next `start` and remaining `count` or `days` when
the next call is possible. Otherwise it names the limit reached, the end of 2100 or
the satellite element set’s epoch window. The schema rejects requests above the ceiling.

**A two-body conjunction is the equal-ecliptic-longitude instant.** `body2` on `conjunction`
searches the Moon or a planet against another, by the longitude each shares seen from Earth's
center, and reports `separation_degrees` there. That separation is not always the closest
approach, and listings that time conjunctions by right ascension differ by hours (days for slow
pairs), which the description says. `conjunction` without `body2` stays the conjunction with the
Sun; the Moon meeting the Sun is `moon_quarter`'s new moon.

**A satellite pass is kept by its visible stretch.** A pass counts when the satellite is above
the horizon, sunlit, and the Sun is below −6° for at least a stretch that reaches 10°, wherever
in the pass that falls, and the stretch is returned (`visible_*`). A pass seen only before the
satellite enters shadow or after it leaves still counts, so `sunlit` means sunlit at the peak
and can be false on a returned pass. Rise, set, and the
stretch's edges are bisected to 1 s between 30-second scan samples.

**A Horizons page is one request.** `limit` defaults to 200 and clamps at 89,999 with a notice.
Horizons counts both endpoints. Reserving the last of its 90,000 rows for the next scheduled
sample lets the tool detect continuation on long spans without a second request.
The request pins `CAL_TYPE=GREGORIAN` so an ISO date before 1582-10-15 names
the instant it says rather than a Julian one, and years are limited to 0100 through 9999, the
years Horizons reads as written. Month and year steps follow the calendar from `start`, so a
resume `start` is derived by the same walk. When the caller omitted `stop`, the continuation
gives its resolved value so later pages retain the original 24-hour window. A name matching several major bodies is an
`ambiguous_designation` listing each ID, not a retryable outage.

**Lunar phase names follow longitude.** `phase_name` uses a principal name within 6° of
0°, 90°, 180° or 270° inclusive. The new moon window crosses 0°. Angular windows vary in
duration with lunar speed. `next_quarters` reports the exact crossings independently.

**The Moon's phase longitude is not a phase angle.** `astronomy_get_moon_phase` reported
`MoonPhase()` — the Moon's ecliptic longitude minus the Sun's, 180 at full — under
`phase_angle_degrees`, the name `astronomy_get_sky_position` and `astronomy_list_visible`
use for the Sun–body–observer angle from `Illumination()`, 0 at full. The moon-phase field is
now `phase_longitude_degrees`, with no alias: a deprecated duplicate would have kept one wire
name meaning two opposite quantities for as long as it lived.

**Stellar motion.** Apply linear Hipparcos-2 proper motions (I/311, pmRA and pmDE)
from J2000 in Julian years, dividing pmRA by the cosine of declination. Binary orbits
are unmodeled. Load the star at each cycle’s search cursor so continuation reproduces
an uninterrupted search. Evaluate transit measurements separately at the published time.

**Star lookups normalize Bayer spellings, not proper-name aliases.** Every catalog
designation is `<Greek letter name> <constellation genitive>`, so two small tables — Greek
symbols, and IAU abbreviations for the catalog's constellations — let `α CMa`, `Alpha CMa`, and
`α Canis Majoris` reach the same index entry. Alternate proper names (`Toliman`) stay a miss,
because each would be a hand-kept alias with no rule behind it. A miss lists all 32 catalog
stars in the message and in `data.catalog_stars`, so a caller can tell a misspelling from a
star that is not bundled; a catalog resource was rejected because only resource-capable
clients would see it.

**A star rises and sets through the body cycle loop.** `astronomy_get_rise_set` takes `star`
with `astronomy_get_sky_position`'s contract and runs the existing cycle search on the star's
`DefineStar` slot: the engine's rise/set and hour-angle searches accept one, and the horizon
test treats it as a point, as it does a planet, so circumpolar and never-rising stars land in
the existing null-crossing cycles and notes. The eight slots are module state any definition
overwrites, so the handler resolves the star in the same synchronous call that searches it; a
target held across calls would compute whichever star another call loaded there since. A star
gets no twilight or `night_in_progress`, which belong to the Sun.

**Visibility notes follow the sky, not magnitude alone.** `visibility_note` is the headline an
agent reads, and it used to call Mercury "bright" at 13:00 local. A body in daylight now reads
"daylight, not naked-eye visible"; one within 15° of the Sun (`GLARE_ELONGATION_DEG`, from the
new `sun_elongation_degrees`, `AngleFromSun()`) reads "N° from the Sun, lost in glare"; either
replaces the brightness adjective. Civil twilight dims without hiding a bright body, so it
follows the adjective as a caveat. The Sun takes no caveat. The Moon and a negative-magnitude
Venus are seen in a blue sky, so they skip the daylight and twilight caveats — but not glare:
at the 2026-01-06 superior conjunction Venus sits about 1° from the Sun, where "very bright"
would be wrong. Nautical and darker skies keep the original wording; a limiting-magnitude model
for twilight sky brightness is out of scope.

## Output Design Notes

- **Capped lists disclose their counts.** `astronomy_get_rise_set` (`count`) and
  `astronomy_find_events` (`count`) return arrays and emit a `totalCount` enrichment via
  `ctx.enrich.total(n)`; past their per-call caps they add `truncated`, `shown`, `cap`, and a
  resume `notice`. `astronomy_get_satellite_passes` emits `totalCount` and a resume `notice`
  when `days` passes its cap. `astronomy_get_ephemeris` (span/`step`) discloses when the inline
  row cap was hit via `ctx.enrich({ truncated, shown, cap })`. `astronomy_list_visible` returns the
  full set meeting the altitude filter (at most 7 solar-system bodies + the 32 optional catalog stars), so no
  cap; `sky_condition`, `sun_altitude_degrees`, and `total_count` are plain output fields, so
  both client surfaces see the gate.
- **Preserve uncertainty; never fabricate.** `magnitude`, `angular_diameter_arcsec`,
  `phase_angle_degrees`, and `illuminated_fraction` are `null` (not 0, not omitted) for
  bodies where `astronomy-engine` can't compute them. `format()` renders "magnitude:
  unavailable" rather than inventing a value.
- **`format()` is content-complete on every tool.** The markdown twin renders RA/Dec, alt/az,
  magnitude, and the visibility note — not just the body name — so `content[]`-only clients
  (Claude Desktop) see the same picture as `structuredContent` clients (Claude Code). The
  visibility note is the agent's headline; it always appears in both surfaces. Numbers
  carry the same way: a value renders as a rounded display figure with its exact
  counterpart in brackets (`RA 4.4116 h [4.411597993526305]`), dropped when the rounded
  string already round-trips. `astronomy_list_visible` carries them too, and used not to:
  tailing every coordinate grows its response about 1.5x, and that size budget was
  originally spent by keeping only the distance's tail. The saving was not worth what it
  cost — it made the one tool whose whole purpose is surveying dozens of bodies at once
  the only tool from which a value could not be recovered without a second call, per body.
  It rounds hardest of any tool here, because its per-body line is read at a glance down a
  long list, and the rounded figure still leads every phrase; the exact value follows it in
  brackets rather than replacing it, so readability and recoverability are not traded
  against each other.
- **`visibility_note` is server-computed prose, not a fabricated metric.** It's a
  deterministic rendering of real values (magnitude, altitude, compass octant from azimuth,
  sky condition, distance from the Sun) —
  no synthetic "confidence score." The brightness adjective maps from actual magnitude
  thresholds.

## Known Limitations

- **Accuracy span.** Core tools reject input dates outside 1900–2100 as `time_out_of_range`.
- **Major bodies only in the core.** Sun, Moon, Mercury–Neptune, Pluto. Comets, asteroids,
  and spacecraft require the Horizons extension; the core can't see them.
- **Catalog coverage.** Use fixed J2000 coordinates for Messier or NGC targets. There is no
  deep-sky name lookup. `DefineStar` holds eight slots at once, so `list_visible` reuses them.
- **No cloud cover / transparency / light pollution.** "Good seeing tonight?" needs the
  weather and dark-sky servers; this server answers only the geometry half.
- **Extension rate limits.** JPL calls run sequentially. CelesTrak requests a two-hour interval
  between fetches of the same object. All three network tools are best-effort and `openWorldHint: true`.
- **Timezone is caller-supplied.** Without `timezone` (and no `ASTRONOMY_DEFAULT_TIMEZONE`),
  output is UTC-only; the server won't infer a zone from coordinates.

## v1 Scope vs. Deferred

**v1 (ships):**

- Five keyless offline core tools: `astronomy_get_sky_position`, `astronomy_get_rise_set`,
  `astronomy_get_moon_phase`, `astronomy_find_events`, `astronomy_list_visible`.
- Three gated tools (off by default): `astronomy_get_ephemeris`, `astronomy_find_close_approaches`,
  `astronomy_get_satellite_passes`.
- One resource (`astronomy://body/{body}`), one prompt (`astronomy_stargazing_plan`).
- Bundled bright-star catalog; both-UTC-and-local output; golden-file determinism tests.

**Deferred:**

- `astronomy_get_exoplanets` over the NASA Exoplanet Archive (keyless TAP) — plausible
  sibling if audience overlap proves out.
- Deep-sky (Messier/NGC) catalog support beyond bright stars.
- Jupiter-moon / Saturn-ring detail (`JupiterMoons`, ring tilt) — `astronomy-engine` supports
  it; not a v1 user goal.
- Light-pollution / Bortle estimation (would need an external dataset).
- Lunar/solar libration, moon-node, and transit-of-Mercury/Venus events — available in the
  engine, deferred until a user goal demands them.
