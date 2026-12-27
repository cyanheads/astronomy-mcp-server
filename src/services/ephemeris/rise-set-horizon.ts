/**
 * @fileoverview The Astronomy Engine horizon model and directed crossing verification.
 */

import { invalidParams } from '@cyanheads/mcp-ts-core/errors';
import {
  type AstroTime,
  Atmosphere,
  Body,
  DEG2RAD,
  Equator,
  Horizon,
  type HourAngleEvent,
  KM_PER_AU,
  MakeTime,
  type Observer,
  RAD2DEG,
  SearchRiseSet,
} from 'astronomy-engine';
import { isModeledElevation } from './observer-elevation.js';

const MILLIS_PER_DAY = 86_400_000;

/** Keep the residual on the same upper-limb horizon as Astronomy Engine's search. */
export function riseSetHorizon(target: Body, observer: Observer, heightMeters: number) {
  const groundMeters = observer.height - heightMeters;
  if (!isModeledElevation(groundMeters)) {
    throw invalidParams('Reference terrain elevation must be between -500 and 100,000 meters.', {
      reason: 'invalid_horizon',
    });
  }
  const dipDegrees = horizonDipDegrees(observer, heightMeters);
  if (!Number.isFinite(dipDegrees)) {
    throw invalidParams('The elevation and height produce an invalid refracted horizon dip.', {
      reason: 'invalid_horizon',
    });
  }
  const correctionDegrees = (34 / 60) * Atmosphere(groundMeters).density - dipDegrees;
  const radiusAu = (target === Body.Sun ? 695700 : target === Body.Moon ? 1738.1 : 0) / KM_PER_AU;
  const residual = (date: Date): number => {
    const equator = Equator(target, date, observer, true, true);
    return (
      Horizon(date, observer, equator.ra, equator.dec).altitude +
      RAD2DEG * Math.asin(radiusAu / equator.dist) +
      correctionDegrees
    );
  };

  return {
    residual,
    aboveAtCulmination(culmination: HourAngleEvent): boolean {
      // Preserve the center-altitude convention for existing level-horizon requests.
      return heightMeters === 0
        ? culmination.hor.altitude > 0
        : residual(culmination.time.date) > 0;
    },
    crossing(direction: 1 | -1, start: Date, limitDays: number): AstroTime | null {
      const candidate = SearchRiseSet(target, observer, direction, start, limitDays, heightMeters);
      if (!candidate) return null;
      const directed = (ms: number): number => direction * residual(new Date(ms));
      const estimate = candidate.date.getTime();
      const end = start.getTime() + limitDays * MILLIS_PER_DAY;
      const low = Math.min(start.getTime(), end);
      const high = Math.max(start.getTime(), end);
      if (
        estimate >= low &&
        estimate <= high &&
        directed(estimate - 100) < 0 &&
        directed(estimate + 100) >= 0
      )
        return candidate;

      /**
       * Envelope of the engine's body-specific altitude slope bounds, in degrees/ms.
       * It bounds the round trip from either same-sign endpoint to a hidden short interval.
       */
      const latitude = (observer.latitude * Math.PI) / 180;
      const slope =
        (370 * Math.abs(Math.cos(latitude)) + 9 * Math.abs(Math.sin(latitude))) / MILLIS_PER_DAY;
      const backwards = limitDays < 0;
      const bracket = (a: number, b: number, fa: number, fb: number): AstroTime | null => {
        if (fa < 0 && fb >= 0) {
          while (b - a > 10) {
            const middle = Math.floor((a + b) / 2);
            const fm = directed(middle);
            if (fm < 0) a = middle;
            else b = middle;
          }
          return MakeTime(new Date((a + b) / 2));
        }
        if (b - a <= 50 || Math.min(Math.abs(fa), Math.abs(fb)) > (slope * (b - a)) / 2)
          return null;
        const middle = Math.floor((a + b) / 2);
        const fm = directed(middle);
        return backwards
          ? (bracket(middle, b, fm, fb) ?? bracket(a, middle, fa, fm))
          : (bracket(a, middle, fa, fm) ?? bracket(middle, b, fm, fb));
      };
      let cursor = start.getTime();
      let value = directed(cursor);
      while (backwards ? cursor > end : cursor < end) {
        const next = backwards
          ? Math.max(end, cursor - 0.42 * MILLIS_PER_DAY)
          : Math.min(end, cursor + 0.42 * MILLIS_PER_DAY);
        const nextValue = directed(next);
        const found = backwards
          ? bracket(next, cursor, nextValue, value)
          : bracket(cursor, next, value, nextValue);
        if (found) return found;
        cursor = next;
        value = nextValue;
      }
      return null;
    },
  };
}

/**
 * Mirror Astronomy Engine 2.1.19's private HorizonDipAngle: oblate Earth radius at
 * terrain elevation and refraction of a ray tangent to that surface.
 */
function horizonDipDegrees(observer: Observer, heightMeters: number): number {
  const flattening = 0.996647180302104;
  const equatorialRadiusKm = 6378.1366;
  const latitude = observer.latitude * DEG2RAD;
  const sinLatitude = Math.sin(latitude);
  const cosLatitude = Math.cos(latitude);
  const c = 1 / Math.hypot(cosLatitude, sinLatitude * flattening);
  const s = c * (flattening * flattening);
  const groundKm = (observer.height - heightMeters) / 1000;
  const radiusMeters =
    1000 *
    Math.hypot(
      (equatorialRadiusKm * c + groundKm) * cosLatitude,
      (equatorialRadiusKm * s + groundKm) * sinLatitude,
    );
  const refraction =
    0.175 * (1 - (0.0065 / 283.15) * (observer.height - (2 / 3) * heightMeters)) ** 3.256;
  const rayFactor = 1 - refraction;
  return -RAD2DEG * (Math.sqrt((2 * rayFactor * heightMeters) / radiusMeters) / rayFactor);
}
