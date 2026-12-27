/**
 * @fileoverview Shared target choices for single positions and rise/set searches.
 * @module mcp-server/tools/position-target
 */
import { z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { STAR_CATALOG } from '@/services/ephemeris/star-catalog.js';
import { BODY_NAMES } from '@/services/ephemeris/types.js';

/** Coordinates are supplied together and describe a fixed direction. */
export const positionTargetInputs = {
  body: z
    .enum(BODY_NAMES)
    .optional()
    .describe('Solar-system body. Omit for a named star or fixed J2000 direction.'),
  star: z
    .string()
    .optional()
    .describe(
      `Named star from a bundled catalog of ${STAR_CATALOG.length} stars — about 30 of the brightest naked-eye stars plus Polaris, not an arbitrary star. Accepts a common name or Bayer designation, with the Greek letter spelled out or as a symbol and the constellation as its genitive or IAU abbreviation (e.g. "Sirius", "Alpha Centauri", "α CMa"). Hyphens and underscores count as spaces. A name outside the catalog fails with the full list of catalog stars. Takes precedence over \`body\`.`,
    ),
  ra_hours: z
    .number()
    .min(0)
    .lt(24)
    .optional()
    .describe(
      'J2000 right ascension in hours [0, 24). Pair with dec_degrees instead of body or star. The direction stays fixed even for coordinates taken from a moving object.',
    ),
  dec_degrees: z
    .number()
    .min(-90)
    .max(90)
    .optional()
    .describe('J2000 declination in degrees [−90, 90]. Supply with ra_hours.'),
};

/** The two tools share the same decision order and recovery instructions. */
export const positionTargetErrors = [
  {
    reason: 'conflicting_target',
    code: JsonRpcErrorCode.InvalidParams,
    when: 'A coordinate was supplied with a body or nonblank star.',
    recovery:
      'Provide either ra_hours and dec_degrees together, or a named target via body or star.',
    thrownBy: 'service',
  },
  {
    reason: 'incomplete_coordinates',
    code: JsonRpcErrorCode.InvalidParams,
    when: 'Only one J2000 coordinate was supplied.',
    recovery: 'Provide both ra_hours and dec_degrees for a fixed J2000 target.',
    thrownBy: 'service',
  },
  {
    reason: 'body_required',
    code: JsonRpcErrorCode.InvalidParams,
    when: 'No body, nonblank star or J2000 coordinates were supplied.',
    recovery:
      'Provide a solar-system body via body, a star name via star, or both ra_hours and dec_degrees.',
  },
] as const;
