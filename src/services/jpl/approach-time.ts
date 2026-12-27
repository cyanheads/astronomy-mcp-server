/**
 * @fileoverview CAD's date filters and Julian days are both in barycentric dynamical time.
 * @module services/jpl/approach-time
 */

import { DeltaT_EspenakMeeus } from 'astronomy-engine';

const MS_PER_DAY = 86_400_000;
const J2000_MS = Date.UTC(2000, 0, 1, 12);

/**
 * NAIF's leap-second kernel, https://naif.jpl.nasa.gov/pub/naif/generic_kernels/lsk/naif0012.tls
 * TAI − UTC starts at 10 s and advances one second on each subsequent effective date.
 * Extend the last known value into the future. Before 1972 use modeled UT1 as civil time.
 */
const offsets = [
  '1972-01',
  '1972-07',
  '1973-01',
  '1974-01',
  '1975-01',
  '1976-01',
  '1977-01',
  '1978-01',
  '1979-01',
  '1980-01',
  '1981-07',
  '1982-07',
  '1983-07',
  '1985-07',
  '1988-01',
  '1990-01',
  '1991-01',
  '1992-07',
  '1993-07',
  '1994-07',
  '1996-01',
  '1997-07',
  '1999-01',
  '2006-01',
  '2009-01',
  '2012-07',
  '2015-07',
  '2017-01',
].map((month) => Date.parse(`${month}-01T00:00:00Z`));

function offsetMs(utcMs: number): number {
  const days = (utcMs - J2000_MS) / MS_PER_DAY;
  const index = offsets.findLastIndex((effective) => effective <= utcMs);
  const ttSeconds = index < 0 ? DeltaT_EspenakMeeus(days) : 32.184 + 10 + index;
  const meanAnomaly = 6.239996 + 1.99096871e-7 * (days * 86400 + ttSeconds);
  return 1000 * (ttSeconds + 0.001657 * Math.sin(meanAnomaly + 0.01671 * Math.sin(meanAnomaly)));
}

/** CAD accepts calendar bounds to the nearest second, without a zone suffix. */
export function approachBound(date: Date): string {
  const utc = date.getTime();
  return new Date(1000 * Math.round((utc + offsetMs(utc)) / 1000)).toISOString().slice(0, -5);
}

/** Convert the unrounded JD. Using CAD's calendar column first can move the result by a minute. */
export function approachMinute(jd: number): string {
  const tdbMs = (jd - 2440587.5) * MS_PER_DAY;
  const estimate = tdbMs - offsetMs(tdbMs);
  const utc = tdbMs - offsetMs(estimate);
  return new Date(60000 * Math.round(utc / 60000)).toISOString().replace('.000Z', 'Z');
}
