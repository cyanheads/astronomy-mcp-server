/** @fileoverview services/ephemeris/moon-phase-name.ts — labels for lunar phase longitude. */

/** Angular distance on either side of a principal phase, independent of lunar speed. */
export const PHASE_WINDOW_DEGREES = 6;

/** Takes the Moon–Sun longitude difference in [0, 360) from Astronomy Engine. */
export function phaseNameFromLongitude(longitude: number): string {
  const radius = PHASE_WINDOW_DEGREES;
  if (longitude <= radius || longitude >= 360 - radius) return 'New Moon';
  if (longitude < 90 - radius) return 'Waxing Crescent';
  if (longitude <= 90 + radius) return 'First Quarter';
  if (longitude < 180 - radius) return 'Waxing Gibbous';
  if (longitude <= 180 + radius) return 'Full Moon';
  if (longitude < 270 - radius) return 'Waning Gibbous';
  if (longitude <= 270 + radius) return 'Last Quarter';
  return 'Waning Crescent';
}
