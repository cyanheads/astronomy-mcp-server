/**
 * @fileoverview Apparent topocentric geometry shared by position, visibility and transit.
 * @module services/ephemeris/target-observation
 */
import {
  AngleBetween,
  type AstroTime,
  Body,
  DEG2RAD,
  DefineStar,
  Equator,
  Illumination,
  KM_PER_AU,
  MakeTime,
  type Observer,
  RAD2DEG,
} from 'astronomy-engine';
import { BODY_META } from './body-data.js';
import type { BodyName, CatalogStar, EventBodyName } from './types.js';

/** Wire names include Earth for event searches, but not as an observing target. */
export const BODY_ENUM: Record<EventBodyName, Body> = {
  sun: Body.Sun,
  moon: Body.Moon,
  earth: Body.Earth,
  mercury: Body.Mercury,
  venus: Body.Venus,
  mars: Body.Mars,
  jupiter: Body.Jupiter,
  saturn: Body.Saturn,
  uranus: Body.Uranus,
  neptune: Body.Neptune,
  pluto: Body.Pluto,
};

/** Catalog positions carry a measured distance. An arbitrary J2000 direction has none. */
export type NamedTarget =
  { kind: 'body'; body: BodyName } | { kind: 'star'; star: { meta: CatalogStar; slot: Body } };

/** A fixed direction has neither catalog motion nor a physical distance. */
export type PositionTarget = NamedTarget | { kind: 'fixed'; raHours: number; decDegrees: number };

function coordinateLabel(value: number): string {
  const padded = value.toFixed(4);
  // Rounding could merge nearby targets or turn a valid RA into 24 hours.
  return Number(padded) === value ? padded : String(value);
}

/** Use the same target identity on a single position and on its rise/set series. */
export function targetLabel(target: PositionTarget): string {
  if (target.kind === 'body') return target.body;
  if (target.kind === 'star') return target.star.meta.name;
  return `RA ${coordinateLabel(target.raHours)}h Dec ${target.decDegrees >= 0 ? '+' : ''}${coordinateLabel(target.decDegrees)}° (J2000)`;
}

/**
 * A slot lasts only until the next synchronous definition. Recreate it at the
 * observation instant or cycle cursor, even if a previous request used the same star.
 */
export function loadTarget(target: PositionTarget, time: AstroTime, slot?: Body): Body {
  if (target.kind === 'body') return BODY_ENUM[target.body];
  if (target.kind === 'fixed') {
    // Suppress parallax for a direction with no distance. Never expose this placeholder.
    const fixedSlot = slot ?? Body.Star1;
    DefineStar(fixedSlot, target.raHours, target.decDegrees, 1_000_000);
    return fixedSlot;
  }
  const { meta } = target.star;
  const starSlot = slot ?? target.star.slot;
  // Hipparcos pmRA is μ_α cos(δ), in mas/year. The catalog epoch is J2000.
  const degreesPerMasYear = time.ut / 365.25 / 3_600_000;
  const ra =
    meta.raHours +
    (meta.pmRaMasPerYear * degreesPerMasYear) / (15 * Math.cos(meta.decDegrees * DEG2RAD));
  const dec = meta.decDegrees + meta.pmDecMasPerYear * degreesPerMasYear;
  DefineStar(starSlot, ra, dec, meta.distanceLightYears);
  return starSlot;
}

/** Both directions are apparent equator-of-date, before horizontal refraction. */
export function observeTarget(
  target: PositionTarget,
  obs: Observer,
  time: AstroTime,
  moon = Equator(Body.Moon, time, obs, true, true),
  slot?: Body,
) {
  const body = loadTarget(target, time, slot);
  const eq = body === Body.Moon ? moon : Equator(body, time, obs, true, true);
  const metadata = target.kind === 'body' ? BODY_META[target.body] : undefined;
  const radiusKm = metadata?.equatorialRadiusKm ?? metadata?.meanRadiusKm;
  const illumination = target.kind === 'body' ? Illumination(body, time) : undefined;
  return {
    body,
    eq,
    magnitude: target.kind === 'star' ? target.star.meta.magnitude : (illumination?.mag ?? null),
    angularDiameterArcsec:
      radiusKm === undefined
        ? null
        : 2 * Math.atan(radiusKm / (eq.dist * KM_PER_AU)) * RAD2DEG * 3600,
    phaseAngleDegrees: illumination?.phase_angle ?? null,
    illuminatedFraction: illumination?.phase_fraction ?? null,
    ...(body !== Body.Moon ? { moonSeparationDegrees: AngleBetween(eq.vec, moon.vec) } : {}),
  };
}

/** Measure at the published millisecond, independently of the slot used for crossings. */
export function transitMeasurements(
  target: PositionTarget,
  obs: Observer,
  transit: Date | undefined,
) {
  if (target.kind === 'body' && target.body === 'sun') return {};
  const time = transit && MakeTime(transit);
  const observation = time && observeTarget(target, obs, time, undefined, Body.Star8);
  const isMoon = target.kind === 'body' && target.body === 'moon';
  return {
    ...(target.kind === 'body'
      ? {
          transitMagnitude: observation?.magnitude ?? null,
          transitAngularDiameterArcsec: observation?.angularDiameterArcsec ?? null,
        }
      : {}),
    ...(!isMoon
      ? { transitMoonSeparationDegrees: observation?.moonSeparationDegrees ?? null }
      : {}),
    transitMoonIlluminatedFraction: isMoon
      ? (observation?.illuminatedFraction ?? null)
      : time
        ? Illumination(Body.Moon, time).phase_fraction
        : null,
  };
}
