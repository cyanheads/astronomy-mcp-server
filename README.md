<div align="center">
  <h1>@cyanheads/astronomy-mcp-server</h1>
  <p><b>What's in the sky, computed offline — planet and moon positions, rise/set, phases, eclipses, and seasons for any place and time via MCP. STDIO or Streamable HTTP.</b>
  <div>8 Tools • 1 Resource • 1 Prompt • 1 Skill</div>
  </p>
</div>

<div align="center">

[![Version](https://img.shields.io/badge/Version-0.6.0-blue.svg?style=flat-square)](./CHANGELOG.md) [![License](https://img.shields.io/badge/License-Apache%202.0-orange.svg?style=flat-square)](./LICENSE) [![Docker](https://img.shields.io/badge/Docker-ghcr.io-2496ED?style=flat-square&logo=docker&logoColor=white)](https://github.com/users/cyanheads/packages/container/package/astronomy-mcp-server) [![MCP SDK](https://img.shields.io/badge/MCP%20SDK-^2.6.0-green.svg?style=flat-square)](https://modelcontextprotocol.io/) [![npm](https://img.shields.io/npm/v/@cyanheads/astronomy-mcp-server?style=flat-square&logo=npm&logoColor=white)](https://www.npmjs.com/package/@cyanheads/astronomy-mcp-server) [![TypeScript](https://img.shields.io/badge/TypeScript-^7.1.2-3178C6.svg?style=flat-square)](https://www.typescriptlang.org/) [![Bun](https://img.shields.io/badge/Bun-v1.5.0%2B-blueviolet.svg?style=flat-square)](https://bun.sh/)

</div>

<div align="center">

[![Install in Claude Desktop](https://img.shields.io/badge/Install_in-Claude_Desktop-D97757?style=for-the-badge&logo=anthropic&logoColor=white)](https://github.com/cyanheads/astronomy-mcp-server/releases/latest/download/astronomy-mcp-server.mcpb) [![Install in Codex](https://img.shields.io/badge/Install_in-Codex-000000?style=for-the-badge&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyByb2xlPSJpbWciIHZpZXdCb3g9IjAgMCAyNCAyNCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48dGl0bGU%2BT3BlbkFJPC90aXRsZT48cGF0aCBmaWxsPSJ3aGl0ZSIgZD0iTTIyLjI4MTkgOS44MjExYTUuOTg0NyA1Ljk4NDcgMCAwIDAtLjUxNTctNC45MTA4IDYuMDQ2MiA2LjA0NjIgMCAwIDAtNi41MDk4LTIuOUE2LjA2NTEgNi4wNjUxIDAgMCAwIDQuOTgwNyA0LjE4MThhNS45ODQ3IDUuOTg0NyAwIDAgMC0zLjk5NzcgMi45IDYuMDQ2MiA2LjA0NjIgMCAwIDAgLjc0MjcgNy4wOTY2IDUuOTggNS45OCAwIDAgMCAuNTExIDQuOTEwNyA2LjA1MSA2LjA1MSAwIDAgMCA2LjUxNDYgMi45MDAxQTUuOTg0NyA1Ljk4NDcgMCAwIDAgMTMuMjU5OSAyNGE2LjA1NTcgNi4wNTU3IDAgMCAwIDUuNzcxOC00LjIwNTggNS45ODk0IDUuOTg5NCAwIDAgMCAzLjk5NzctMi45MDAxIDYuMDU1NyA2LjA1NTcgMCAwIDAtLjc0NzUtNy4wNzI5em0tOS4wMjIgMTIuNjA4MWE0LjQ3NTUgNC40NzU1IDAgMCAxLTIuODc2NC0xLjA0MDhsLjE0MTktLjA4MDQgNC43NzgzLTIuNzU4MmEuNzk0OC43OTQ4IDAgMCAwIC4zOTI3LS42ODEzdi02LjczNjlsMi4wMiAxLjE2ODZhLjA3MS4wNzEgMCAwIDEgLjAzOC4wNTJ2NS41ODI2YTQuNTA0IDQuNTA0IDAgMCAxLTQuNDk0NSA0LjQ5NDR6bS05LjY2MDctNC4xMjU0YTQuNDcwOCA0LjQ3MDggMCAwIDEtLjUzNDYtMy4wMTM3bC4xNDIuMDg1MiA0Ljc4MyAyLjc1ODJhLjc3MTIuNzcxMiAwIDAgMCAuNzgwNiAwbDUuODQyOC0zLjM2ODV2Mi4zMzI0YS4wODA0LjA4MDQgMCAwIDEtLjAzMzIuMDYxNUw5Ljc0IDE5Ljk1MDJhNC40OTkyIDQuNDk5MiAwIDAgMS02LjE0MDgtMS42NDY0ek0yLjM0MDggNy44OTU2YTQuNDg1IDQuNDg1IDAgMCAxIDIuMzY1NS0xLjk3MjhWMTEuNmEuNzY2NC43NjY0IDAgMCAwIC4zODc5LjY3NjVsNS44MTQ0IDMuMzU0My0yLjAyMDEgMS4xNjg1YS4wNzU3LjA3NTcgMCAwIDEtLjA3MSAwbC00LjgzMDMtMi43ODY1QTQuNTA0IDQuNTA0IDAgMCAxIDIuMzQwOCA3Ljg3MnptMTYuNTk2MyAzLjg1NThMMTMuMTAzOCA4LjM2NCAxNS4xMTkyIDcuMmEuMDc1Ny4wNzU3IDAgMCAxIC4wNzEgMGw0LjgzMDMgMi43OTEzYTQuNDk0NCA0LjQ5NDQgMCAwIDEtLjY3NjUgOC4xMDQydi01LjY3NzJhLjc5Ljc5IDAgMCAwLS40MDctLjY2N3ptMi4wMTA3LTMuMDIzMWwtLjE0Mi0uMDg1Mi00Ljc3MzUtMi43ODE4YS43NzU5Ljc3NTkgMCAwIDAtLjc4NTQgMEw5LjQwOSA5LjIyOTdWNi44OTc0YS4wNjYyLjA2NjIgMCAwIDEgLjAyODQtLjA2MTVsNC44MzAzLTIuNzg2NmE0LjQ5OTIgNC40OTkyIDAgMCAxIDYuNjgwMiA0LjY2ek04LjMwNjUgMTIuODYzbC0yLjAyLTEuMTYzOGEuMDgwNC4wODA0IDAgMCAxLS4wMzgtLjA1NjdWNi4wNzQyYTQuNDk5MiA0LjQ5OTIgMCAwIDEgNy4zNzU3LTMuNDUzN2wtLjE0Mi4wODA1TDguNzA0IDUuNDU5YS43OTQ4Ljc5NDggMCAwIDAtLjM5MjcuNjgxM3ptMS4wOTc2LTIuMzY1NGwyLjYwMi0xLjQ5OTggMi42MDY5IDEuNDk5OHYyLjk5OTRsLTIuNTk3NCAxLjQ5OTctMi42MDY3LTEuNDk5N1oiLz48L3N2Zz4%3D)](https://developers.openai.com/codex/mcp) [![Install in GitHub Copilot](https://img.shields.io/badge/Install_in-GitHub_Copilot-000000?style=for-the-badge&logo=githubcopilot&logoColor=white)](https://vscode.dev/redirect?url=vscode:mcp/install?%7B%22name%22%3A%22astronomy-mcp-server%22%2C%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40cyanheads%2Fastronomy-mcp-server%22%5D%7D)

[![Framework](https://img.shields.io/badge/Built%20on-@cyanheads/mcp--ts--core-67E8F9?style=flat-square)](https://www.npmjs.com/package/@cyanheads/mcp-ts-core)

</div>

<div align="center">

**Public Hosted Server:** [https://astronomy.caseyjhand.com/mcp](https://astronomy.caseyjhand.com/mcp)

</div>

---

## Overview

Observational astronomy for any place and time: sky positions, rise/set and twilight times, moon phases, and the next eclipse, equinox, opposition, or conjunction — or just ask what's visible right now. Computed locally by [`astronomy-engine`](https://github.com/cosinekitty/astronomy), with optional JPL Horizons ephemerides, JPL close approaches to Earth, and CelesTrak satellite passes.

### Tools

| Tool | Description |
|:---|:---|
| `astronomy_get_sky_position` | Apparent position of a body, named star, or fixed J2000 direction: RA/Dec, alt/az, ecliptic, magnitude, phase, Moon separation, Sun elongation, constellation |
| `astronomy_get_rise_set` | Rise, set, and transit times for a body, named star, or fixed J2000 direction, plus civil, nautical, and astronomical twilight for the Sun |
| `astronomy_get_moon_phase` | Illuminated fraction, phase name, synodic age, and the next four quarter phases with Earth–Moon distances |
| `astronomy_find_events` | Next eclipses, equinoxes, solstices, moon quarters, oppositions, conjunctions, greatest elongations, apsides, or meteor-shower maxima |
| `astronomy_list_visible` | Naked-eye bodies and optional bright stars meeting the altitude filter, with above-horizon bodies listed first and visibility notes for each |
| `astronomy_get_ephemeris` | Small-body or spacecraft ephemeris from JPL Horizons (opt-in) |
| `astronomy_find_close_approaches` | Asteroids and comets passing near Earth, with identifiers for Horizons (opt-in) |
| `astronomy_get_satellite_passes` | Visible satellite passes from a CelesTrak element set propagated with SGP4 (opt-in) |

### Resources

| Resource | Description |
|:---|:---|
| `astronomy://body/{body}` | Reference card for a solar-system body: name, type, mean radius, naked-eye visibility |

Tool-only clients get the same type, radius, and naked-eye fields inline from `astronomy_get_sky_position`.

### Prompts

| Prompt | Description |
|:---|:---|
| `astronomy_stargazing_plan` | Plan a night of stargazing from a place, chaining the astronomy tools with geocoding and weather steps |

### Skills

| Skill | Description |
|:---|:---|
| [`astronomy-guide`](./skills/astronomy-guide/SKILL.md) | Chaining the tools for observing questions: anchoring dates to the observer's local night, what "visible" means per tool, Moon interference, eclipses from a place, and the opt-in JPL and satellite tools |

Plugin installs load it from `skills/`; MCP clients that support the Skills extension read it as `skill://astronomy-guide/SKILL.md`.

Design reference: [`docs/design.md`](./docs/design.md).

## Capability reference

### `astronomy_get_sky_position` <sub>tool</sub>

- Supply a `body` (`sun`, `moon`, `mercury` … `pluto`) or a `star` (takes precedence). The 32-star catalog accepts common names and Bayer designations (`Sirius`, `α CMa`, `Alpha-Centauri`, `alpha_cen`) and lists alternatives on `star_not_found`.
- For a fixed J2000 direction, supply only `ra_hours` [0, 24) and `dec_degrees` [−90, 90] as the target. Distance, magnitude, diameter and phase are null. Only solar-system bodies carry `body_metadata` (`type`, `mean_radius_km`, `naked_eye`).
- Returns apparent `equatorial` and `ecliptic` coordinates of date, refraction-corrected `horizontal` coordinates, `constellation`, `magnitude`, `angular_diameter_arcsec` (equatorial planetary width excluding rings), `phase_angle_degrees` and `illuminated_fraction`.
- `sun_elongation_degrees` is geocentric. `moon_separation_degrees` measures from the observer before refraction, even with the Moon below the horizon, and is omitted for the Moon itself.

---

### `astronomy_get_rise_set` <sub>tool</sub>

- Search one `body`, `star`, or fixed J2000 pair (`ra_hours`, `dec_degrees`) from `start` (default now). `count` defaults to 1 and accepts up to 366. Each call returns up to 31 cycles. For a larger request the notice gives the next `start` and `count` or explains that the next cycle starts after 2100.
- `star` takes the same catalog names as `astronomy_get_sky_position` and wins over `body`; `body` echoes the catalog name (`Sirius` for `α CMa`), a miss fails as `star_not_found`, and only the Sun gets twilight
- Set `elevation` to the observer’s altitude above sea level. At a summit or overlook, `height_above_horizon` gives the vertical distance in meters to the terrain or water forming the horizon (default 0). A lower horizon advances rise and delays set. Twilight uses its usual solar angles.
- Each cycle carries `rise_utc`, `set_utc`, `transit_utc`, and `transit_altitude_degrees`; a circumpolar or never-rising target gets `null` rise/set and a `note` instead of an error
- At transit, planets (including Pluto) and the Moon get magnitude and disc width. All targets except the Sun get the Moon’s illuminated fraction, plus separation for planets, stars and fixed directions. Applicable values are null if transit is missing.
- For `body: "sun"`, `twilight` holds civil, nautical, and astronomical dusk/dawn pairs for the night after each cycle's day. When the first day begins after `start`, `night_in_progress` holds the preceding night, including polar nights without a sunset; the first cycle otherwise carries its own night. Each pair stays within that night, and times before `start` remain included

---

### `astronomy_get_moon_phase` <sub>tool</sub>

- Geocentric: takes only `time` (default now) and an optional `timezone`
- Returns `illuminated_fraction`, `phase_name`, `age_days`, `next_quarters`, and `phase_longitude_degrees` (0 new, 180 full), which is not the `phase_angle_degrees` of `astronomy_get_sky_position`
- `phase_name` uses New Moon, First Quarter, Full Moon and Last Quarter within 6° of 0°, 90°, 180° and 270° respectively, including the boundaries. Between those windows it names the waxing or waning crescent or gibbous phase. `next_quarters` gives exact times and Earth–Moon center-to-center `distance_km`.

---

### `astronomy_find_events` <sub>tool</sub>

- One `event` (`solar_eclipse`, `lunar_eclipse`, `equinox`, `solstice`, `moon_quarter`, `opposition`, `conjunction`, `max_elongation`, `perigee_apogee`, `meteor_shower`) and the next `count` occurrences, default 1. `count` accepts up to 200. Each call returns up to 20 events. The notice gives the next `start` and `count` or explains that the search reached the end of 2100.
- Body-relative events require `body` (`body_required`); a body the event doesn't apply to fails as `body_not_supported`, and `conjunction` with `body2` takes the Moon or a planet different from `body` (`invalid_body_pair` otherwise) and reports `separation_degrees`
- Eclipses and meteor showers take an optional observer (`latitude` and `longitude` together, else `incomplete_observer`); for eclipses it adds `local_visible`, `contact_altitudes_degrees` and `contact_azimuths_degrees` (clockwise from north), including directions below the horizon
- With a `timezone`, each eclipse also carries `contacts_local`: the `contacts` phases keyed `<phase>_local`, each with the zone offset in force at that contact's own instant, and null where `contacts` is null
- `meteor_shower` returns the maxima of nine major annual showers (Quadrantids, April Lyrids, η-Aquariids, Southern δ-Aquariids, Perseids, Orionids, Leonids, Geminids, Ursids) with `zhr`, the J2000 radiant, activity dates, and the Moon's geocentric `moon_illuminated_fraction`; an observer adds `radiant_altitude_degrees` and `sun_altitude_degrees` at the maximum. `shower` narrows the search to one by IMO code or name, and a miss fails as `shower_not_found`. Maxima are the calendar's nominal ones, with no outburst predictions
- Eclipses and meteor showers are included when their peak is at or after `start`; eclipse contacts and shower activity dates may precede `start`
- `moon_quarter` includes Earth–Moon center-to-center `distance_km` and `distance_au` at each quarter.
- `calendar_edition` and `zhr_has_plus` preserve the source and printed rate (e.g. Perseids 110+) across peak years. Source: International Meteor Organization, [2027 Meteor Shower Calendar, Table 5](https://www.imo.net/files/meteor-shower/cal2027.pdf#page=25), IMO INFO(3-26), ed. Jürgen Rendtel, DOI [10.13140/RG.2.2.16856.46082](https://doi.org/10.13140/RG.2.2.16856.46082).

---

### `astronomy_list_visible` <sub>tool</sub>

- Observer coordinates and one evaluation instant, `time` (default now, not a window); `min_altitude` (default 0) and `include_stars` (default false) shape the list
- Returns `sky_condition` (`daylight`, `civil_twilight`, `nautical_twilight`, `astronomical_twilight`, `dark`), `sun_altitude_degrees`, and `bodies`. A negative `min_altitude` includes objects below the horizon. Objects above it rank first, with each group ordered by brightness and then altitude. Each `visibility_note` accounts for the horizon, daylight, civil twilight, and glare within 15° of the Sun
- Each row except the Moon includes `moon_separation_degrees`, even if the Moon fails the altitude filter.

---

### `astronomy_get_ephemeris` <sub>tool</sub>

- Use a catalog `designation` (`433 Eros`, `1P/Halley`, `3I/ATLAS`), an explicit Horizons command, or a negative spacecraft SPK-ID. Check `target_name` — `Eros` finds Kerberos, while `Eros;` searches small bodies.
- For `ambiguous_designation` (`Halley`, `Mars`), choose a listed small-body record with a trailing semicolon or a bare major-body ID. Use `DES=73P;CAP;NOFRAG` for the parent of 73P.
- `start` defaults to now, `stop` to 24 h later and `step` to `1h` (a count plus `m`, `h`, `d`, `mo`, or `y`). A `timezone` adds `time_local` to every UTC row, even without coordinates.
- Rows carry astrometric ICRF (J2000) `ra_hours`/`dec_degrees`, `distance_au`, `magnitude`, `constellation`, `sun_elongation_degrees`, `visibility` (`morning`, `evening`, or null), `moon_separation_degrees` and `moon_illuminated_fraction`. Supply `latitude` and `longitude` for site-relative values, alt/az, `sky_condition` and `moon_above_horizon` (estimated locally when a target event replaces the Moon flag).
- `limit` sets the rows per page (default 200). Requests above 89,999 are clamped to that limit with a notice. When `truncated` is true, use the notice’s next `start` and keep the original `stop` and `step`. If you omitted `stop`, the notice supplies its resolved value. `target_name` identifies the object Horizons resolved
- Correct the named input for `observer_is_target`, `body_not_found`, `invalid_step`, `invalid_elevation`, `time_out_of_range`, or `request_rejected`. For `output_length_exceeded`, lower `limit` or shorten the span.
- Registered only when `ASTRONOMY_ENABLE_HORIZONS=true`.

---

### `astronomy_find_close_approaches` <sub>tool</sub>

- Search [JPL CAD](https://ssd-api.jpl.nasa.gov/doc/cad.html) for Earth encounters from `start` (now) through `stop` (60 days later) within `max_distance_au` (0.05). The same filters apply with a single `designation` such as `99942` or `2004 MN4`.
- Sort by `date` (default), `distance`, or `size` (ascending absolute magnitude H, a proxy with missing H first). Use `next_offset` as the next zero-based `offset` with the returned dates and same filters and sort. `limit` defaults to 20 and clamps at 1,000 with a notice.
- Each approach gives the nearest UTC minute, timing uncertainty, distance in au and lunar distances, distance bounds, relative speed, and H and diameter when known. Times assume the last known leap-second offset for future dates and approximate UTC by UT1 before 1972.
- Pass `ephemeris_designation` as `designation` to `astronomy_get_ephemeris` for sky positions. Both tools register only when `ASTRONOMY_ENABLE_HORIZONS=true`.

---

### `astronomy_get_satellite_passes` <sub>tool</sub>

- Exactly one of `norad_id` or `name` (ISS, Hubble/HST, and Tiangong/CSS resolve directly; other names are matched against CelesTrak, and an ambiguous one fails as `ambiguous_satellite_name` listing candidates); `start` must be within 30 days of `element_set_epoch_utc` (accuracy generally decreases farther from this epoch, especially with drag or maneuvers), and `days` defaults to 7
- `days` accepts up to 30, with 10 days searched per call. For a longer request the notice gives the next `start` and `days` or explains that the next start falls outside the element set’s 30-day epoch window.
- Returns `norad_id`, `satellite_name`, and `passes` whose visible stretch (sunlit, above the horizon, Sun below −6°) reaches 10° elevation, each with rise/peak/set times and azimuths, `peak_altitude_degrees`, `duration_seconds`, `sunlit` at peak, and `visible_start_utc`/`visible_end_utc`
- Registered only when `ASTRONOMY_ENABLE_SATELLITES=true`

---

### `astronomy://body/{body}` <sub>resource</sub>

- `{body}` is one of `sun`, `moon`, `mercury` … `pluto`, with name completion; anything else fails as `unknown_body`
- `application/json` card with `body`, `name`, `type` (`star`/`planet`/`moon`/`dwarf`), `mean_radius_km`, and `naked_eye`

---

### `astronomy_stargazing_plan` <sub>prompt</sub>

- Arguments: `location` required; `date` (`YYYY-MM-DD`) optional, defaults to tonight
- Returns one user message that chains `astronomy_get_rise_set` (sun, then moon), `astronomy_get_moon_phase`, `astronomy_list_visible` with `include_stars`, and `astronomy_find_events` for `meteor_shower` (searched from four weeks before the night, keeping the showers active that night), plus the geocoding and weather steps this server doesn't cover

## Features

Built on [`@cyanheads/mcp-ts-core`](https://github.com/cyanheads/mcp-ts-core): stdio and Streamable HTTP transports, pluggable auth (`none` / `jwt` / `oauth`), swappable storage (`in-memory`, `filesystem`, `Supabase`, `Cloudflare KV/R2/D1`), structured logging with optional OpenTelemetry tracing.

Astronomy-specific:

- Keyless, offline, deterministic core: the five core tools need no network, API key, or rate limit, and return the same answer for the same body, time, and observer
- Catalog stars use linear Hipparcos-2 proper motion from J2000, without binary orbits. Fixed directions have no proper motion or orbit tracking.
- Times outside the engine's high-accuracy span (≈1900–2100) fail as `time_out_of_range`; the Horizons tool is bounded by each target's own data span instead
- ISO 8601 times without a zone are UTC. Except for UTC-only close approaches, an IANA `timezone` or `ASTRONOMY_DEFAULT_TIMEZONE` adds `*_local` fields alongside UTC.
- Resolve place names to latitude, longitude and a timezone upstream. The server neither geocodes nor infers a zone from coordinates.
- `elevation` defaults to 0 m. The range is −500 to 100,000 m for core and satellite observers (reference terrain for rise/set), and strictly between −20,000 and 40,000,000 m for Horizons.
- JPL requests run one at a time per process. On `pacer_shed`, wait `retryAfter` seconds. Upstream failures surface as `horizons_unavailable`, `cad_unavailable` or `celestrak_unavailable` without falling back to core output.

Agent-friendly output:

- Uncertainty preserved: `magnitude`, `angular_diameter_arcsec`, `phase_angle_degrees`, and `illuminated_fraction` are `null` where the engine can't compute them, rendered as "unavailable", never zeroed
- Deterministic visibility notes: `visibility_note` comes from real magnitude, altitude, sky condition, and Sun elongation, not a synthetic score
- Typed error contracts: each declared failure carries a typed `reason` and a recovery hint, so callers can correct and retry
- Exact values behind rounded text: `format()` pairs each rounded figure with its exact value in brackets (`RA 4.4116 h [4.411597993526305]`), so a `content[]`-only client loses no precision

## Getting started

### Public Hosted Instance

A public instance is available at `https://astronomy.caseyjhand.com/mcp` — no installation required. It serves Streamable HTTP; each client takes its own config shape.

For Claude Code:

```sh
claude mcp add --transport http astronomy-mcp-server https://astronomy.caseyjhand.com/mcp
```

For Cline (`cline_mcp_settings.json`):

```json
{
  "mcpServers": {
    "astronomy-mcp-server": {
      "type": "streamableHttp",
      "url": "https://astronomy.caseyjhand.com/mcp"
    }
  }
}
```

For Cursor (`mcp.json`):

```json
{
  "mcpServers": {
    "astronomy-mcp-server": {
      "url": "https://astronomy.caseyjhand.com/mcp"
    }
  }
}
```

Claude Desktop adds remote servers under Settings → Connectors.

### Self-Hosted / Local

Add the following to your MCP client configuration file. The core tools need no configuration; set `ASTRONOMY_ENABLE_HORIZONS` and/or `ASTRONOMY_ENABLE_SATELLITES` to `true` to register the extensions.

```json
{
  "mcpServers": {
    "astronomy-mcp-server": {
      "type": "stdio",
      "command": "bunx",
      "args": ["@cyanheads/astronomy-mcp-server@latest"],
      "env": {
        "MCP_TRANSPORT_TYPE": "stdio",
        "MCP_LOG_LEVEL": "info"
      }
    }
  }
}
```

Or with npx (no Bun required):

```json
{
  "mcpServers": {
    "astronomy-mcp-server": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@cyanheads/astronomy-mcp-server@latest"],
      "env": {
        "MCP_TRANSPORT_TYPE": "stdio",
        "MCP_LOG_LEVEL": "info"
      }
    }
  }
}
```

Or with Docker:

```json
{
  "mcpServers": {
    "astronomy-mcp-server": {
      "type": "stdio",
      "command": "docker",
      "args": ["run", "-i", "--rm", "-e", "MCP_TRANSPORT_TYPE=stdio", "ghcr.io/cyanheads/astronomy-mcp-server:latest"]
    }
  }
}
```

For Streamable HTTP, set the transport and start the server:

```sh
MCP_TRANSPORT_TYPE=http MCP_HTTP_PORT=3010 bun run start:http
# Server listens at http://localhost:3010/mcp
```

### Prerequisites

- [Bun v1.5.0](https://bun.sh/) or higher (or Node.js v24+).
- No API key. The core works offline and the optional JPL and CelesTrak tools are keyless.

### Installation

1. **Clone the repository:**

```sh
git clone https://github.com/cyanheads/astronomy-mcp-server.git
```

2. **Navigate into the directory:**

```sh
cd astronomy-mcp-server
```

3. **Install dependencies:**

```sh
bun install
```

4. **Configure environment (optional):**

```sh
cp .env.example .env
# edit .env only to enable the extensions or override a default
```

## Configuration

Every variable is optional; the core runs with none set.

| Variable | Description | Default |
|:---|:---|:---|
| `ASTRONOMY_ENABLE_HORIZONS` | Register `astronomy_get_ephemeris` (JPL Horizons) and `astronomy_find_close_approaches` (JPL CAD). | `false` |
| `ASTRONOMY_ENABLE_SATELLITES` | Register `astronomy_get_satellite_passes` (CelesTrak + SGP4). | `false` |
| `ASTRONOMY_DEFAULT_TIMEZONE` | Fallback IANA timezone when a call omits `timezone` or sends `""`. Unset means UTC-only output. | none |
| `ASTRONOMY_REQUEST_TIMEOUT_MS` | HTTP timeout for JPL and CelesTrak requests, in ms. | `15000` |
| `ASTRONOMY_TLE_CACHE_TTL_MS` | In-process element-set cache TTL, in ms. The 2 h default follows CelesTrak's refetch guidance. | `7200000` |
| `ASTRONOMY_HORIZONS_BASE_URL` | JPL Horizons API endpoint. | `https://ssd.jpl.nasa.gov/api/horizons.api` |
| `ASTRONOMY_CELESTRAK_BASE_URL` | CelesTrak GP endpoint. | `https://celestrak.org/NORAD/elements/gp.php` |
| `MCP_TRANSPORT_TYPE` | Transport: `stdio` or `http`. | `stdio` |
| `MCP_HTTP_PORT` | HTTP server port. | `3010` |
| `MCP_SESSION_MODE` | HTTP session mode: `stateless`, `stateful`, or `auto`. | `stateless` |
| `MCP_AUTH_MODE` | Authentication: `none`, `jwt`, or `oauth`. | `none` |
| `MCP_LOG_LEVEL` | Log level (`debug`, `info`, `warning`, `error`, etc.). | `info` |
| `OTEL_ENABLED` | Enable [OpenTelemetry](https://github.com/cyanheads/mcp-ts-core/tree/main/docs/telemetry). | `false` |
| `MCP_USAGE_REPORTING` | Set to `true` to send a daily summary of tool-call counts, failure types, and latency to the server's author. Never includes argument values, results, or error messages. Respects `DO_NOT_TRACK`. See [Usage reports](#usage-reports). | unset (off) |

See [`.env.example`](./.env.example) for the full list of optional overrides.

### Usage reports

Usage reports (telemetry) are **off by default**. Set `MCP_USAGE_REPORTING=true` to opt in. The server also accepts `1`, `yes`, `on`, `y`, and `enabled`, ignoring case. Set `DO_NOT_TRACK=1` to disable reports even when opted in. A blank `DO_NOT_TRACK`, an unresolved `${…}` placeholder, `0`, `false`, `no`, or `off` leaves the choice to `MCP_USAGE_REPORTING`.

When on, the server sends a summary to `https://telemetry.cyanheads.com/v1/reports` once a day and at shutdown: tool-call counts, failure types, latency, the server and runtime versions, OS, and CPU architecture. It identifies the install only by a keyed hash of a random ID and never includes argument values, results, error messages, environment values, or hostnames. Set `MCP_USAGE_REPORTING_ENDPOINT` to use your own receiver. [Full report format](https://github.com/cyanheads/mcp-ts-core/blob/main/framework-skills/api-telemetry/SKILL.md#usage-reports).

## Running the server

### Local development

- **Build and run:**

  ```sh
  # One-time build
  bun run rebuild

  # Run the built server
  bun run start:stdio
  # or
  bun run start:http
  ```

- **Run checks and tests:**

  ```sh
  bun run devcheck   # Lint, format, typecheck, security
  bun run test       # Vitest test suite
  bun run lint:mcp   # Validate MCP definitions against spec
  ```

### Docker

```sh
docker build -t astronomy-mcp-server .
docker run --rm -p 3010:3010 astronomy-mcp-server
```

The Dockerfile defaults to HTTP transport, stateless session mode, and logs to `/var/log/astronomy-mcp-server`. OpenTelemetry peer dependencies are installed by default — build with `--build-arg OTEL_ENABLED=false` to omit them.

## Project structure

| Directory | Purpose |
|:---|:---|
| `src/index.ts` | `createApp()` entry point — registers tools/resources/prompts and inits services. |
| `src/config` | Server-specific environment variable parsing and validation with Zod. |
| `src/mcp-server/tools` | Tool definitions (`*.tool.ts`). Five core tools plus three opt-in tools. |
| `src/mcp-server/resources` | Resource definitions (`*.resource.ts`). Body reference card. |
| `src/mcp-server/prompts` | Prompt definitions (`*.prompt.ts`). Stargazing plan. |
| `src/services/ephemeris` | Offline compute core — `astronomy-engine` wrapper, body table, bright-star catalog. |
| `src/services/horizons` | JPL Horizons HTTP client (extension). |
| `src/services/jpl` | Close approaches, time conversion and shared JPL queue and designation handling. |
| `src/services/satellite` | CelesTrak element-set fetch and SGP4 propagation (extension). |
| `tests/` | Unit and integration tests mirroring `src/`. |

## Development guide

See [`CLAUDE.md`](./CLAUDE.md) for development guidelines and architectural rules. The short version:

- Handlers throw, framework catches — no `try/catch` in tool logic
- Use `ctx.log` for request-scoped logging, `ctx.state` for tenant-scoped storage
- Register new tools and resources in the `createApp()` arrays in `src/index.ts`
- Normalize raw engine/API values to the domain type; preserve uncertainty as `null` and never fabricate missing fields

## Contributing

Issues are welcome. Run checks and tests before submitting:

```sh
bun run devcheck
bun run test
```

## License

Apache-2.0 — see [LICENSE](./LICENSE) for details.
