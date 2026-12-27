---
name: astronomy-guide
description: Chain astronomy_* tools to plan a local night, judge Moon interference, check eclipses and meteor showers, find when stars or fixed J2000 directions rise, and follow an asteroid or comet from an Earth close approach to its sky position. Covers the 1900–2100 core span and the optional JPL and satellite tools.
license: Apache-2.0
metadata:
  author: "cyanheads"
  version: "1.3"
---

## Scope

- The keyless offline core covers the Sun, Moon, Mercury through Neptune, Pluto, 32 bright stars and fixed J2000 directions for 1900–2100.
- Supply coordinates for deep-sky targets. There’s no galaxy, nebula or cluster name lookup. Get cloud cover from a weather server and aurora forecasts from a space-weather server. Light pollution is outside this server’s scope.
- `ASTRONOMY_ENABLE_HORIZONS` enables both `astronomy_find_close_approaches` (JPL CAD) and `astronomy_get_ephemeris` (JPL Horizons). `ASTRONOMY_ENABLE_SATELLITES` enables `astronomy_get_satellite_passes` (CelesTrak).

## Identifiers

- Use a catalog form such as `433 Eros`, `1P/Halley` or `3I/ATLAS` for Horizons. Confirm `target_name` before using positions. A bare `Eros` resolves to Kerberos, while `Eros;` restricts the lookup to small bodies.
- On `ambiguous_designation` (e.g. `Halley`), use a listed small-body record number followed by `;`, or `DES=73P;CAP;NOFRAG` for the parent of 73P. Major bodies take bare IDs and spacecraft take negative SPK-IDs.

## Gates

- **Check the tool list before promising an extension answer.** If the required tool is missing, tell the user which tool the deployment needs. Never approximate a comet position or satellite pass from the core tools.
- **Anchor a date to the observer's local day.** A bare date (`2026-10-28`) starts at 00:00 UTC. In Seattle that can return the previous evening’s sunset. For the requested night, convert local midday on that date to UTC and use it as `start` for `astronomy_get_rise_set`. Pass `timezone` and confirm the dates of sunset, dusk and the following dawn in the `*_local` fields where those crossings occur.
- **Dark starts at astronomical dusk, not sunset.** The dark-sky window runs from astronomical (−18°) dusk to astronomical dawn. In `astronomy_list_visible`, `civil_twilight`, `nautical_twilight`, and `astronomical_twilight` are all brighter than `dark`.
- **Read each `visibility_note` before recommending an object.** A negative `min_altitude` can include bodies below the horizon. Even above it, a planet can be lost in daylight or solar glare. Use the note together with `sky_condition`. Set `include_stars` for catalog stars. For Uranus, Neptune, or Pluto, use `astronomy_get_sky_position`.
- **For sunrise or sunset from a summit**, pass `height_above_horizon` when you know how far the observer stands above the terrain or water forming the horizon. Summit elevation alone gives the observer’s height above sea level. A nearby ridge can obscure the modeled crossing.
- **Moon phase does not say whether the Moon is up.** The phase is geocentric. Before calling a night moon-washed or moon-free, get the Moon's rise and set with `astronomy_get_rise_set` over the same night and compare them with the dark window.
- **Outside 1900–2100 every core tool fails `time_out_of_range`.** Where `astronomy_get_ephemeris` is listed, it reaches other dates for a major body by its Horizons ID number — `301` for the Moon, `499` for Mars — returning position, distance, magnitude, constellation, and angle from the Sun (altitude and azimuth with an observer), but no phase name, rise/set, or event search. Its RA/Dec are J2000 (astrometric ICRF), so they differ from `astronomy_get_sky_position`'s apparent of-date values, by more the further the date is from 2000 — about 4° for Mars in 1700. Without it, the date is out of reach.

Magnitude runs backwards: lower is brighter, negative is very bright, and about 6 is the naked-eye limit under a dark sky.

## Workflows

### Tonight's sky from a place

The `astronomy_stargazing_plan` prompt templates this chain for users.

1. Resolve coordinates and an IANA timezone upstream.
2. `astronomy_get_rise_set` for `sun`, `start` at local midday: sunset, astronomical dusk, and the next astronomical dawn.
3. Call `astronomy_get_moon_phase` for the illuminated fraction and `astronomy_get_rise_set` for `moon` with `count` 2. If the Moon is already up, the first cycle has no rise. Use its set, any later rise and the polar notes to check which parts of the dark window are moonlit.
4. `astronomy_list_visible` at an instant after astronomical dusk, with `include_stars` set and a `min_altitude` of about 10 to drop horizon-grazers. It evaluates one instant; a second call before astronomical dawn finds the objects that rise late.
5. `astronomy_find_events` with `meteor_shower` at the observer's coordinates, `start` four weeks before the night and `count` 5. Keep the showers whose activity dates cover it (Meteor showers, below).
6. Cloud cover and transparency from a weather server.

### Can I see a planet this week?

- `astronomy_get_rise_set` for the planet with `count` 7, read against the Sun's dark window: it shows whether the planet is an evening object, a morning object rising after midnight, or up only in daylight.
- `astronomy_find_events` places it in its cycle: `conjunction` with `body` alone is when it sits beside the Sun, lost in its glare for weeks around that date; `opposition` (Mars through Pluto) is when it is up all night; `max_elongation` is the best showing for Mercury and Venus.
- Compare `transit_magnitude` and `transit_angular_diameter_arcsec` by night. Read `transit_moon_separation_degrees` with `transit_moon_illuminated_fraction` and check whether the Moon is up. A missing transit leaves those values null.
- Confirm a chosen time with `astronomy_list_visible` or `astronomy_get_sky_position`. Both report `moon_separation_degrees` even when the Moon is down or filtered out. For the lit fraction, check the Moon’s `illuminated_fraction`.

### Fixed targets and meteor radiants

- Give `astronomy_get_sky_position` or `astronomy_get_rise_set` a J2000 pair instead of a body or star. For M31 use `ra_hours: 0.7123` and `dec_degrees: 41.269`. For a shower, map `radiant_ra_hours` and `radiant_dec_degrees` to those inputs.
- Horizons rows supply J2000 coordinates, but reusing one freezes the direction. Follow a moving object with successive ephemeris rows. The apparent coordinates of date returned by the core are unsuitable as J2000 inputs.

### Comparing full moons

Filter `astronomy_find_events` results for `event: "moon_quarter"` to `quarter: "full"` and rank by `distance_km` from Earth’s center. A sky position measures from the observer.

### Eclipses

- **From a place**, pass `latitude` and `longitude` to `astronomy_find_events`. Solar `kind` and contacts then describe the site. Lunar contacts remain geocentric. With a `timezone`, read `contacts_local` for local clock times.
- Check `contact_altitudes_degrees` and `contact_azimuths_degrees` (clockwise from north) against the local horizon. A negative altitude means the phase occurs below the horizon. A null means that phase never occurs. `local_visible` only requires one visible contact.
- To find the next total eclipse, page through results for `kind: "total"` and check visibility during totality. A notice that the search reached the end of the supported span rules out further results only through 2100.
- **Duration of totality.** For a local solar eclipse or a lunar eclipse, subtract `total_begin_utc` from `total_end_utc` in `contacts` when both are present. For a local annular eclipse the pair bounds the ring phase. A partial eclipse has no total phase, and global solar results supply only the peak.
- **Where it is total**: the global search (no observer) returns at most the point of greatest eclipse. No tool returns the path of totality, so test a specific place with the local search instead of judging from that point.

### Meteor showers

- `astronomy_find_events` with `event` `meteor_shower` returns the maxima of nine major annual showers, each with `zhr`, the radiant, activity dates, and the Moon's illuminated fraction; `shower` narrows it to one by IMO code or name. A latitude and longitude together add the radiant's and the Sun's altitude at the maximum, which can fall in daylight.
- Preserve the printed plus when `zhr_has_plus` is true. `calendar_edition` identifies the source even for another year’s peak. ZHR is an idealized rate, with no local count guarantee or outburst forecast.
- A shower counts when its maximum is at or after `start`, so a search from tonight skips one already past its maximum but still active. To check a night, set `start` four weeks before it and `count` to 5. Keep the showers whose `activity_start_date` to `activity_end_date` covers that night, as the `astronomy_stargazing_plan` prompt does.
- `moon_illuminated_fraction` is geocentric. Moon interference across the night still comes from the Moon's rise and set (`astronomy_get_rise_set` for `moon`) against the dark window.

### Satellites

- Tell the user where to look from the visible stretch — `visible_start_utc` to `visible_end_utc` with their altitudes and azimuths — not from rise and set: the satellite can rise in Earth's shadow and only appear partway through the pass.
- `start` must fall within 30 days of the current element set's epoch, before or after it — in practice, roughly the past month or the next month from today. Starts outside that interval fail `time_out_of_range`. Compare each pass with `element_set_epoch_utc` because accuracy generally falls with distance from epoch, especially after maneuvers.

### Asteroids and comets

- For nearby objects, call `astronomy_find_close_approaches`. A single-object lookup still applies the 60-day and 0.05 au defaults. Keep the resolved dates and filters when continuing with `next_offset`. An exhausted page says nothing about earlier matches.
- Pass the row’s `ephemeris_designation` unchanged as `designation` to `astronomy_get_ephemeris`. Use the approach time and uncertainty to choose a window. Closest approach alone says nothing about local visibility.
- For "where will this comet be next month", request a `1d` step across the month with observer coordinates for altitude and azimuth, and confirm `target_name` is the object meant. Each row names its `constellation`, for finding the object on a chart, and carries `sun_elongation_degrees` with `visibility` — how far it sits from the Sun and whether it is a morning or evening object; one close to the Sun stays in twilight.
- For an observing window, sample more often around dusk and dawn. Compare `sky_condition`, altitude, `moon_above_horizon`, `moon_separation_degrees` and `moon_illuminated_fraction`. The Moon’s horizon state is estimated locally when Horizons substitutes a target event marker. A null is unknown.
