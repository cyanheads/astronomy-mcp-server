/**
 * @fileoverview Static reference data for the ephemeris layer: per-body radii,
 *   body type and naked-eye visibility. Loaded
 *   once at module init — no upstream, no per-request allocation.
 * @module services/ephemeris/body-data
 */

import type { BodyName } from './types.js';

export type BodyType = 'star' | 'planet' | 'moon' | 'dwarf';

export interface BodyMeta {
  /** Planetary disc radius where it differs from the mean. Excludes rings. */
  equatorialRadiusKm?: number;
  /** Mean radius reported by the body card. */
  meanRadiusKm: number;
  /** Naked-eye visible under typical conditions. */
  nakedEye: boolean;
  /** Canonical display name. */
  name: string;
  /** Classification. */
  type: BodyType;
}

/**
 * Mean radii from IAU / NASA fact sheets. Equatorial radii for apparent planet
 * widths from https://ssd.jpl.nasa.gov/planets/phys_par.html.
 */
export const BODY_META: Record<BodyName, BodyMeta> = {
  sun: { name: 'Sun', type: 'star', meanRadiusKm: 695700, nakedEye: true },
  moon: { name: 'Moon', type: 'moon', meanRadiusKm: 1737.4, nakedEye: true },
  mercury: {
    name: 'Mercury',
    type: 'planet',
    meanRadiusKm: 2439.7,
    equatorialRadiusKm: 2440.53,
    nakedEye: true,
  },
  venus: { name: 'Venus', type: 'planet', meanRadiusKm: 6051.8, nakedEye: true },
  mars: {
    name: 'Mars',
    type: 'planet',
    meanRadiusKm: 3389.5,
    equatorialRadiusKm: 3396.19,
    nakedEye: true,
  },
  jupiter: {
    name: 'Jupiter',
    type: 'planet',
    meanRadiusKm: 69911,
    equatorialRadiusKm: 71492,
    nakedEye: true,
  },
  saturn: {
    name: 'Saturn',
    type: 'planet',
    meanRadiusKm: 58232,
    equatorialRadiusKm: 60268,
    nakedEye: true,
  },
  uranus: {
    name: 'Uranus',
    type: 'planet',
    meanRadiusKm: 25362,
    equatorialRadiusKm: 25559,
    nakedEye: false,
  },
  neptune: {
    name: 'Neptune',
    type: 'planet',
    meanRadiusKm: 24622,
    equatorialRadiusKm: 24764,
    nakedEye: false,
  },
  pluto: { name: 'Pluto', type: 'dwarf', meanRadiusKm: 1188.3, nakedEye: false },
};
