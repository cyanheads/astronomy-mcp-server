/**
 * @fileoverview Height range of Astronomy Engine's atmospheric model.
 * @module services/ephemeris/observer-elevation
 */

/** The bounds apply to terrain for horizon dip, and to the site for a level horizon. */
export function isModeledElevation(meters: number): boolean {
  return meters >= -500 && meters <= 100_000;
}
