import { EARTH_RADIUS_M, SPEED_KMH } from './constants';
import type { GeoPoint } from './types';

const RADIANS = Math.PI / 180;

/** Great-circle distance in whole metres (haversine). */
export function distanceMetres(a: GeoPoint, b: GeoPoint): number {
  const phiA = a.lat * RADIANS;
  const phiB = b.lat * RADIANS;
  const dPhi = (b.lat - a.lat) * RADIANS;
  const dLambda = (b.lon - a.lon) * RADIANS;
  const h = Math.sin(dPhi / 2) ** 2 + Math.cos(phiA) * Math.cos(phiB) * Math.sin(dLambda / 2) ** 2;
  return Math.round(2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.max(0, Math.sqrt(h)))));
}

/** Travel time in whole minutes at the fixed speed, rounded up. */
export function travelMinutes(a: GeoPoint, b: GeoPoint): number {
  const metresPerHour = SPEED_KMH * 1000;
  return Math.floor((distanceMetres(a, b) * 60 + metresPerHour - 1) / metresPerHour);
}
