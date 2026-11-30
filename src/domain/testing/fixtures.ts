import type { Absence, Caregiver, Client, GeoPoint, Id, Interval, Schedule, Visit } from '../types';
import { MINUTE_MS } from '../units';

/** Points on one meridian; the comment gives the travel time from `P0`. */
export const P0: GeoPoint = { lat: 45.5, lon: -73.57 };
export const P11: GeoPoint = { lat: 45.539, lon: -73.57 }; // 11 min
export const P12: GeoPoint = { lat: 45.5432, lon: -73.57 }; // 12 min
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

/**
 * The ranking baseline: visit `x` of client `X` (at `P12`, 12 minutes from `P0`) on
 * Thursday 2027-06-17 10:00-11:00, unassigned and requiring an `lpn`; caregiver `k`
 * (an `rn` at home `P0`, English, available Thursday 08:00-18:00) passes every filter.
 * The week is the one starting Sunday 2027-06-13 (day offsets -48 to 96 hours from `at(0)`).
 */
export const X_START = at(58);
export const X_END = at(59);
export const THURSDAY_WINDOW: Interval = { start: at(56), end: at(66) };

export const baseCaregiver = (id: Id = 'k', extra: Partial<Caregiver> = {}): Caregiver => ({
  ...caregiverAt(P0, [THURSDAY_WINDOW], id),
  ...extra,
});

export const baseClient = (extra: Partial<Client> = {}): Client => ({
  id: 'X',
  location: P12,
  requiredLanguage: null,
  preferences: [],
  excludedCaregiverIds: [],
  pastCaregiverIds: [],
  ...extra,
});

export const targetVisit = (extra: Partial<Visit> = {}): Visit =>
  visitAt('x', 'X', X_START, X_END, null, { requiredCredential: 'lpn', ...extra });

export const baseSchedule = (parts: Partial<Schedule> = {}): Schedule => ({
  caregivers: [baseCaregiver()],
  clients: [baseClient()],
  visits: [targetVisit()],
  absences: [],
  ...parts,
});

/**
 * One visit per listed length (in minutes), assigned to caregiver `k`, at client `X`, on
 * consecutive days from `firstDayAt`, each starting 08:00: one visit per day, so no travel
 * leg between them. The days are 24 hours apart, so the start is 08:00 local time only in a
 * week without a clock change. Gives a caregiver an exact number of weekly minutes.
 */
export const backgroundVisits = (
  lengths: readonly number[],
  firstDayAt: number,
  prefix = 'bg',
): Visit[] =>
  lengths.map((minutes, i) => {
    const start = firstDayAt + (i * 24 + 8) * 60 * MINUTE_MS;
    return visitAt(`${prefix}${i}`, 'X', start, start + minutes * MINUTE_MS, 'k');
  });

/** Sunday 2027-06-13 00:00, the first day of the baseline week. */
export const SUNDAY = at(-48);
/** Sunday 2027-06-20 00:00, the first day of the following week. */
export const NEXT_SUNDAY = at(120);
