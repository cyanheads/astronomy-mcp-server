/**
 * @fileoverview Bundled bright-star catalog — a curated subset of the brightest
 *   naked-eye stars with J2000 (EQJ) right ascension, declination, distance, and
 *   apparent magnitude. Feeds astronomy-engine's DefineStar so list_visible,
 *   get_sky_position, and get_rise_set can answer for named stars. Static asset, no
 *   upstream; loaded once at module init. Coordinates from the Hipparcos / Yale Bright
 *   Star catalogs. Linear proper motions (no binary orbits) from Hipparcos-2,
 *   van Leeuwen (2007), I/311/hip2, columns pmRA and pmDE in mas/year.
 *   https://vizier.cfa.harvard.edu/vizier/ftp/cats/i/311/
 *   Also holds the Greek-letter and constellation-abbreviation tables that let a Bayer
 *   designation be written `α CMa` or `Alpha CMa` as well as `Alpha Canis Majoris`.
 * @module services/ephemeris/star-catalog
 */

import type { CatalogStar } from './types.js';

/**
 * RA is in sidereal hours [0,24); Dec in degrees [-90,90]; distance in light-years.
 * The set covers the brightest stars plus the pole star — enough to answer named-star
 * queries without bundling a multi-thousand-entry table that would never fit the eight
 * DefineStar slots simultaneously anyway.
 */
export const STAR_CATALOG: readonly CatalogStar[] = [
  {
    name: 'Sirius',
    pmRaMasPerYear: -546.01, // HIP 32349
    pmDecMasPerYear: -1223.07,
    designation: 'Alpha Canis Majoris',
    raHours: 6.7525,
    decDegrees: -16.7161,
    distanceLightYears: 8.6,
    magnitude: -1.46,
  },
  {
    name: 'Canopus',
    pmRaMasPerYear: 19.93, // HIP 30438
    pmDecMasPerYear: 23.24,
    designation: 'Alpha Carinae',
    raHours: 6.3992,
    decDegrees: -52.6957,
    distanceLightYears: 310,
    magnitude: -0.74,
  },
  {
    name: 'Rigil Kentaurus',
    pmRaMasPerYear: -3679.25, // HIP 71683
    pmDecMasPerYear: 473.67,
    designation: 'Alpha Centauri',
    raHours: 14.6601,
    decDegrees: -60.8356,
    distanceLightYears: 4.4,
    magnitude: -0.27,
  },
  {
    name: 'Arcturus',
    pmRaMasPerYear: -1093.39, // HIP 69673
    pmDecMasPerYear: -2000.06,
    designation: 'Alpha Bootis',
    raHours: 14.261,
    decDegrees: 19.1825,
    distanceLightYears: 37,
    magnitude: -0.05,
  },
  {
    name: 'Vega',
    pmRaMasPerYear: 200.94, // HIP 91262
    pmDecMasPerYear: 286.23,
    designation: 'Alpha Lyrae',
    raHours: 18.6156,
    decDegrees: 38.7837,
    distanceLightYears: 25,
    magnitude: 0.03,
  },
  {
    name: 'Capella',
    pmRaMasPerYear: 75.25, // HIP 24608
    pmDecMasPerYear: -426.89,
    designation: 'Alpha Aurigae',
    raHours: 5.2782,
    decDegrees: 45.998,
    distanceLightYears: 43,
    magnitude: 0.08,
  },
  {
    name: 'Rigel',
    pmRaMasPerYear: 1.31, // HIP 24436
    pmDecMasPerYear: 0.5,
    designation: 'Beta Orionis',
    raHours: 5.2423,
    decDegrees: -8.2016,
    distanceLightYears: 860,
    magnitude: 0.13,
  },
  {
    name: 'Procyon',
    pmRaMasPerYear: -714.59, // HIP 37279
    pmDecMasPerYear: -1036.8,
    designation: 'Alpha Canis Minoris',
    raHours: 7.655,
    decDegrees: 5.225,
    distanceLightYears: 11.5,
    magnitude: 0.34,
  },
  {
    name: 'Achernar',
    pmRaMasPerYear: 87, // HIP 7588
    pmDecMasPerYear: -38.24,
    designation: 'Alpha Eridani',
    raHours: 1.6286,
    decDegrees: -57.2367,
    distanceLightYears: 139,
    magnitude: 0.46,
  },
  {
    name: 'Betelgeuse',
    pmRaMasPerYear: 27.54, // HIP 27989
    pmDecMasPerYear: 11.3,
    designation: 'Alpha Orionis',
    raHours: 5.9195,
    decDegrees: 7.4071,
    distanceLightYears: 640,
    magnitude: 0.5,
  },
  {
    name: 'Hadar',
    pmRaMasPerYear: -33.27, // HIP 68702
    pmDecMasPerYear: -23.16,
    designation: 'Beta Centauri',
    raHours: 14.0637,
    decDegrees: -60.373,
    distanceLightYears: 390,
    magnitude: 0.61,
  },
  {
    name: 'Altair',
    pmRaMasPerYear: 536.23, // HIP 97649
    pmDecMasPerYear: 385.29,
    designation: 'Alpha Aquilae',
    raHours: 19.8464,
    decDegrees: 8.8683,
    distanceLightYears: 17,
    magnitude: 0.77,
  },
  {
    name: 'Acrux',
    pmRaMasPerYear: -35.83, // HIP 60718
    pmDecMasPerYear: -14.86,
    designation: 'Alpha Crucis',
    raHours: 12.4433,
    decDegrees: -63.0991,
    distanceLightYears: 320,
    magnitude: 0.77,
  },
  {
    name: 'Aldebaran',
    pmRaMasPerYear: 63.45, // HIP 21421
    pmDecMasPerYear: -188.94,
    designation: 'Alpha Tauri',
    raHours: 4.5987,
    decDegrees: 16.5093,
    distanceLightYears: 65,
    magnitude: 0.85,
  },
  {
    name: 'Antares',
    pmRaMasPerYear: -12.11, // HIP 80763
    pmDecMasPerYear: -23.3,
    designation: 'Alpha Scorpii',
    raHours: 16.4901,
    decDegrees: -26.432,
    distanceLightYears: 550,
    magnitude: 1.09,
  },
  {
    name: 'Spica',
    pmRaMasPerYear: -42.35, // HIP 65474
    pmDecMasPerYear: -30.67,
    designation: 'Alpha Virginis',
    raHours: 13.4199,
    decDegrees: -11.1613,
    distanceLightYears: 250,
    magnitude: 1.04,
  },
  {
    name: 'Pollux',
    pmRaMasPerYear: -626.55, // HIP 37826
    pmDecMasPerYear: -45.8,
    designation: 'Beta Geminorum',
    raHours: 7.7553,
    decDegrees: 28.0262,
    distanceLightYears: 34,
    magnitude: 1.14,
  },
  {
    name: 'Fomalhaut',
    pmRaMasPerYear: 328.95, // HIP 113368
    pmDecMasPerYear: -164.67,
    designation: 'Alpha Piscis Austrini',
    raHours: 22.9608,
    decDegrees: -29.6222,
    distanceLightYears: 25,
    magnitude: 1.16,
  },
  {
    name: 'Deneb',
    pmRaMasPerYear: 2.01, // HIP 102098
    pmDecMasPerYear: 1.85,
    designation: 'Alpha Cygni',
    raHours: 20.6905,
    decDegrees: 45.2803,
    distanceLightYears: 2600,
    magnitude: 1.25,
  },
  {
    name: 'Mimosa',
    pmRaMasPerYear: -42.97, // HIP 62434
    pmDecMasPerYear: -16.18,
    designation: 'Beta Crucis',
    raHours: 12.7953,
    decDegrees: -59.6888,
    distanceLightYears: 280,
    magnitude: 1.25,
  },
  {
    name: 'Regulus',
    pmRaMasPerYear: -248.73, // HIP 49669
    pmDecMasPerYear: 5.59,
    designation: 'Alpha Leonis',
    raHours: 10.1395,
    decDegrees: 11.9672,
    distanceLightYears: 79,
    magnitude: 1.35,
  },
  {
    name: 'Adhara',
    pmRaMasPerYear: 3.24, // HIP 33579
    pmDecMasPerYear: 1.33,
    designation: 'Epsilon Canis Majoris',
    raHours: 6.977,
    decDegrees: -28.9721,
    distanceLightYears: 430,
    magnitude: 1.5,
  },
  {
    name: 'Castor',
    pmRaMasPerYear: -191.45, // HIP 36850
    pmDecMasPerYear: -145.19,
    designation: 'Alpha Geminorum',
    raHours: 7.5767,
    decDegrees: 31.8883,
    distanceLightYears: 51,
    magnitude: 1.57,
  },
  {
    name: 'Shaula',
    pmRaMasPerYear: -8.53, // HIP 85927
    pmDecMasPerYear: -30.8,
    designation: 'Lambda Scorpii',
    raHours: 17.5602,
    decDegrees: -37.1038,
    distanceLightYears: 570,
    magnitude: 1.62,
  },
  {
    name: 'Bellatrix',
    pmRaMasPerYear: -8.11, // HIP 25336
    pmDecMasPerYear: -12.88,
    designation: 'Gamma Orionis',
    raHours: 5.4188,
    decDegrees: 6.3497,
    distanceLightYears: 250,
    magnitude: 1.64,
  },
  {
    name: 'Elnath',
    pmRaMasPerYear: 22.76, // HIP 25428
    pmDecMasPerYear: -173.58,
    designation: 'Beta Tauri',
    raHours: 5.4382,
    decDegrees: 28.6075,
    distanceLightYears: 130,
    magnitude: 1.65,
  },
  {
    name: 'Alnilam',
    pmRaMasPerYear: 1.44, // HIP 26311
    pmDecMasPerYear: -0.78,
    designation: 'Epsilon Orionis',
    raHours: 5.6036,
    decDegrees: -1.2019,
    distanceLightYears: 2000,
    magnitude: 1.69,
  },
  {
    name: 'Alnitak',
    pmRaMasPerYear: 3.19, // HIP 26727
    pmDecMasPerYear: 2.03,
    designation: 'Zeta Orionis',
    raHours: 5.6793,
    decDegrees: -1.9426,
    distanceLightYears: 800,
    magnitude: 1.74,
  },
  {
    name: 'Alioth',
    pmRaMasPerYear: 111.91, // HIP 62956
    pmDecMasPerYear: -8.24,
    designation: 'Epsilon Ursae Majoris',
    raHours: 12.9004,
    decDegrees: 55.9598,
    distanceLightYears: 81,
    magnitude: 1.76,
  },
  {
    name: 'Dubhe',
    pmRaMasPerYear: -134.11, // HIP 54061
    pmDecMasPerYear: -34.7,
    designation: 'Alpha Ursae Majoris',
    raHours: 11.0621,
    decDegrees: 61.751,
    distanceLightYears: 120,
    magnitude: 1.79,
  },
  {
    name: 'Mirfak',
    pmRaMasPerYear: 23.75, // HIP 15863
    pmDecMasPerYear: -26.23,
    designation: 'Alpha Persei',
    raHours: 3.4054,
    decDegrees: 49.8612,
    distanceLightYears: 510,
    magnitude: 1.79,
  },
  {
    name: 'Polaris',
    pmRaMasPerYear: 44.48, // HIP 11767
    pmDecMasPerYear: -11.85,
    designation: 'Alpha Ursae Minoris',
    raHours: 2.5302,
    decDegrees: 89.2641,
    distanceLightYears: 433,
    magnitude: 1.98,
  },
];

/**
 * Greek letter symbol → the spelled-out name every catalog `designation` leads with, so a
 * Bayer designation written `α CMa` resolves like `Alpha CMa`.
 */
const GREEK_LETTER_NAMES: Readonly<Record<string, string>> = {
  α: 'Alpha',
  β: 'Beta',
  γ: 'Gamma',
  δ: 'Delta',
  ε: 'Epsilon',
  ζ: 'Zeta',
  η: 'Eta',
  θ: 'Theta',
  ι: 'Iota',
  κ: 'Kappa',
  λ: 'Lambda',
  μ: 'Mu',
  ν: 'Nu',
  ξ: 'Xi',
  ο: 'Omicron',
  π: 'Pi',
  ρ: 'Rho',
  σ: 'Sigma',
  τ: 'Tau',
  υ: 'Upsilon',
  φ: 'Phi',
  χ: 'Chi',
  ψ: 'Psi',
  ω: 'Omega',
};

/** `GREEK_LETTER_NAMES` with the names lower-cased, e.g. `α` → `alpha`, for case-folded lookups. */
export const GREEK_LETTERS: ReadonlyMap<string, string> = new Map(
  Object.entries(GREEK_LETTER_NAMES).map(([symbol, spelled]) => [symbol, spelled.toLowerCase()]),
);

/**
 * IAU three-letter constellation abbreviation → the genitive every catalog `designation`
 * ends with, for the constellations the catalog draws from. A star added from a new
 * constellation needs its row here for `Alpha <abbr>` to resolve.
 */
export const CONSTELLATION_GENITIVES: Readonly<Record<string, string>> = {
  Aql: 'Aquilae',
  Aur: 'Aurigae',
  Boo: 'Bootis',
  CMa: 'Canis Majoris',
  CMi: 'Canis Minoris',
  Car: 'Carinae',
  Cen: 'Centauri',
  Cru: 'Crucis',
  Cyg: 'Cygni',
  Eri: 'Eridani',
  Gem: 'Geminorum',
  Leo: 'Leonis',
  Lyr: 'Lyrae',
  Ori: 'Orionis',
  Per: 'Persei',
  PsA: 'Piscis Austrini',
  Sco: 'Scorpii',
  Tau: 'Tauri',
  UMa: 'Ursae Majoris',
  UMi: 'Ursae Minoris',
  Vir: 'Virginis',
};
