import type { Absence, Caregiver, GeoPoint, Id, Interval, Schedule, Visit } from '../types';
import { MINUTE_MS } from '../units';

/** Points on one meridian; the comment gives the travel time from `P0`. */
export const P0: GeoPoint = { lat: 45.5, lon: -73.57 };
export const P15: GeoPoint = { lat: 45.555, lon: -73.57 }; // 15 min
export const P20: GeoPoint = { lat: 45.573, lon: -73.57 }; // 20 min
export const P21: GeoPoint = { lat: 45.577, lon: -73.57 }; // 21 min

/** Tuesday 2027-06-15 00:00 in Toronto (EDT). */
export const TUESDAY = Date.UTC(2027, 5, 15, 4);

/** The instant `hours` after Tuesday local midnight (may be negative or above 24). */
export const at = (hours: number, minutes = 0): number =>
  TUESDAY + (hours * 60 + minutes) * MINUTE_MS;

export const caregiverAt = (
  home: GeoPoint,
  availability: readonly Interval[] = [],
  id: Id = 'c',
): Caregiver => ({
  id,
  credential: 'rn',
  languages: ['en'],
  homeLocation: home,
  availability,
  attributes: [],
});

export const visitAt = (
  id: Id,
  clientId: Id,
  start: number,
  end: number,
  assignedCaregiverId: Id | null = 'c',
  extra: Partial<Visit> = {},
): Visit => ({
  id,
  clientId,
  start,
  end,
  requiredCredential: 'psw',
  acuity: 'low',
  flexibility: 'fixed',
  serviceType: 'personal_care',
  assignedCaregiverId,
  leftOpen: null,
  ...extra,
});

export const absenceOf = (caregiverId: Id, start: number, end: number): Absence => ({
  id: `absence-${caregiverId}-${start}`,
  caregiverId,
  start,
  end,
  reason: 'sick',
});

/** Clients `A`, `B`, `C` at the given points. */
export function scheduleOf(
  caregivers: readonly Caregiver[],
  visits: readonly Visit[],
  points: { A: GeoPoint; B?: GeoPoint; C?: GeoPoint },
  absences: readonly Absence[] = [],
): Schedule {
  const clients = Object.entries(points).map(([id, location]) => ({
    id,
    location,
    requiredLanguage: null,
    preferences: [],
    excludedCaregiverIds: [],
    pastCaregiverIds: [],
  }));
  return { caregivers, clients, visits, absences };
}
