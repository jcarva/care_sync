import fc from 'fast-check';
import {
  ABSENCE_REASONS,
  ACUITY_CODES,
  CREDENTIAL_CODES,
  FLEXIBILITY_CODES,
  LANGUAGE_CODES,
  LEAVE_OPEN_REASONS,
  PREFERENCE_TAGS,
  SERVICE_TYPE_CODES,
} from '../codes';
import { MAX_INSTANT, MIN_INSTANT } from '../constants';
import { P0 } from './fixtures';
import type { Absence, Caregiver, Client, GeoPoint, Id, Interval, Schedule, Visit } from '../types';
import { MINUTE_MS } from '../units';

/** Sunday 2027-03-07 00:00 in Toronto (UTC-5). */
const BASE_MS = Date.UTC(2027, 2, 7, 5);

/** 21 days; includes the 2027-03-14 spring-forward. */
const SPAN_MIN = 21 * 24 * 60;

const instantAt = (minutes: number): number => BASE_MS + minutes * MINUTE_MS;

const uniqueIds = (minLength: number, maxLength: number): fc.Arbitrary<Id[]> =>
  fc.uniqueArray(
    fc.oneof(
      fc.string({ minLength: 1, maxLength: 6 }),
      fc.string({ unit: 'binary', minLength: 1, maxLength: 6 }),
      fc.constantFrom('__proto__', 'constructor', 'toString', 'valueOf'),
    ),
    { minLength, maxLength },
  );

export const geoPoint = (): fc.Arbitrary<GeoPoint> =>
  fc.record({
    lat: fc.double({ min: -90, max: 90, noNaN: true }),
    lon: fc.double({ min: -180, max: 180, noNaN: true }),
  });

/** Whole-minute instants over the supported range, biased towards its ends and the 2027 clock changes. */
export const supportedInstant = (): fc.Arbitrary<number> =>
  fc.oneof(
    fc
      .integer({ min: MIN_INSTANT / MINUTE_MS, max: MAX_INSTANT / MINUTE_MS })
      .map((minutes) => minutes * MINUTE_MS),
    fc.constantFrom(
      MIN_INSTANT,
      MAX_INSTANT,
      Date.UTC(2027, 2, 14, 6, 59),
      Date.UTC(2027, 2, 14, 7, 0),
      Date.UTC(2027, 10, 7, 5, 59),
      Date.UTC(2027, 10, 7, 6, 0),
    ),
  );

const subarrayOf = <T>(values: readonly T[], minLength = 0): fc.Arbitrary<T[]> =>
  fc.subarray([...values], { minLength });

/** Normalised windows: strictly separated, in shuffled order. */
const availability = (): fc.Arbitrary<Interval[]> =>
  fc
    .tuple(
      fc.integer({ min: 0, max: 12_000 }),
      fc.array(
        fc.record({
          gap: fc.integer({ min: 1, max: 2500 }),
          length: fc.integer({ min: 60, max: 720 }),
        }),
        { maxLength: 5 },
      ),
    )
    .map(([first, steps]) => {
      let cursor = first;
      return steps.map(({ gap, length }): Interval => {
        const start = cursor + gap;
        cursor = start + length;
        return { start: instantAt(start), end: instantAt(cursor) };
      });
    })
    .chain((windows) => fc.shuffledSubarray(windows, { minLength: windows.length }));

const caregiver = (id: Id): fc.Arbitrary<Caregiver> =>
  fc.record({
    id: fc.constant(id),
    credential: fc.constantFrom(...CREDENTIAL_CODES),
    languages: subarrayOf(LANGUAGE_CODES, 1),
    homeLocation: geoPoint(),
    availability: availability(),
    attributes: subarrayOf(PREFERENCE_TAGS),
  });

const client = (id: Id, caregiverIds: readonly Id[]): fc.Arbitrary<Client> =>
  fc.record({
    id: fc.constant(id),
    location: geoPoint(),
    requiredLanguage: fc.option(fc.constantFrom(...LANGUAGE_CODES), { nil: null }),
    preferences: subarrayOf(PREFERENCE_TAGS),
    excludedCaregiverIds: subarrayOf(caregiverIds),
    pastCaregiverIds: subarrayOf(caregiverIds),
  });

const interval = (): fc.Arbitrary<Interval> =>
  fc
    .tuple(fc.integer({ min: 0, max: SPAN_MIN - 1 }), fc.integer({ min: 1, max: 480 }))
    .map(([start, length]) => ({ start: instantAt(start), end: instantAt(start + length) }));

/** A visit placed anywhere in the span, or inside one window of one caregiver. */
const placement = (
  caregivers: readonly Caregiver[],
): fc.Arbitrary<{ window: Interval; assignTo: Id | null }> => {
  const free = fc.record({
    window: interval(),
    assignTo: fc.option(fc.constantFrom(...caregivers.map((c) => c.id)), { nil: null }),
  });
  const withWindows = caregivers.filter((c) => c.availability.length > 0);
  if (withWindows.length === 0) return free;
  const inWindow = fc
    .tuple(fc.constantFrom(...withWindows), fc.nat(), fc.nat(), fc.nat(), fc.boolean())
    .map(([who, pick, lengthPick, offsetPick, assigned]) => {
      const win = who.availability[pick % who.availability.length]!;
      const minutes = (win.end - win.start) / MINUTE_MS;
      const length = 1 + (lengthPick % Math.min(480, minutes));
      const offset = offsetPick % (minutes - length + 1);
      const start = win.start + offset * MINUTE_MS;
      return {
        window: { start, end: start + length * MINUTE_MS },
        assignTo: assigned ? who.id : null,
      };
    });
  return fc.oneof(free, inWindow);
};

const visit = (
  id: Id,
  clientIds: readonly Id[],
  caregivers: readonly Caregiver[],
): fc.Arbitrary<Visit> =>
  fc
    .record({
      id: fc.constant(id),
      clientId: fc.constantFrom(...clientIds),
      placed: placement(caregivers),
      requiredCredential: fc.constantFrom(...CREDENTIAL_CODES),
      acuity: fc.constantFrom(...ACUITY_CODES),
      flexibility: fc.constantFrom(...FLEXIBILITY_CODES),
      serviceType: fc.constantFrom(...SERVICE_TYPE_CODES),
      leftOpenReason: fc.option(fc.constantFrom(...LEAVE_OPEN_REASONS), { nil: null }),
    })
    .map(({ placed, leftOpenReason, ...rest }) => ({
      ...rest,
      start: placed.window.start,
      end: placed.window.end,
      assignedCaregiverId: placed.assignTo,
      leftOpen: placed.assignTo === null ? leftOpenReason : null,
    }));

const absence = (id: Id, caregiverIds: readonly Id[]): fc.Arbitrary<Absence> =>
  fc
    .record({
      id: fc.constant(id),
      caregiverId: fc.constantFrom(...caregiverIds),
      window: interval(),
      reason: fc.constantFrom(...ABSENCE_REASONS),
    })
    .map(({ window, ...rest }) => ({ ...rest, start: window.start, end: window.end }));

/**
 * Schedules that pass validation by construction: ids unique per kind, whole-minute
 * instants, normalised availability, references only to generated ids. Overlaps,
 * absences over assigned visits and visits outside availability are allowed.
 */
export function validSchedule(): fc.Arbitrary<Schedule> {
  return fc
    .tuple(uniqueIds(1, 6), uniqueIds(1, 6), uniqueIds(0, 16), uniqueIds(0, 4))
    .chain(([caregiverIds, clientIds, visitIds, absenceIds]) =>
      fc.tuple(...caregiverIds.map(caregiver)).chain((caregivers) =>
        fc.record({
          caregivers: fc.constant(caregivers),
          clients: fc.tuple(...clientIds.map((id) => client(id, caregiverIds))),
          visits: fc.tuple(...visitIds.map((id) => visit(id, clientIds, caregivers))),
          absences: fc.tuple(...absenceIds.map((id) => absence(id, caregiverIds))),
        }),
      ),
    );
}

const shuffledCopy = <T>(values: readonly T[]): fc.Arbitrary<T[]> =>
  fc.shuffledSubarray([...values], { minLength: values.length });

/** The same schedule with every list (and every availability list) in a generated order. */
export function reordered(schedule: Schedule): fc.Arbitrary<Schedule> {
  return fc.record({
    caregivers: fc
      .tuple(
        ...schedule.caregivers.map((c) =>
          shuffledCopy(c.availability).map((availability): Caregiver => ({ ...c, availability })),
        ),
      )
      .chain(shuffledCopy),
    clients: shuffledCopy(schedule.clients),
    visits: shuffledCopy(schedule.visits),
    absences: shuffledCopy(schedule.absences),
  });
}

/** Maps any number to a fixed offset in [0, 0.2) degrees (deterministic). */
const spread = (x: number): number => ((Math.abs(x) * 7919) % 1) * 0.2;

const nearP0 = (point: GeoPoint): GeoPoint => ({
  lat: P0.lat + spread(point.lat),
  lon: P0.lon + spread(point.lon),
});

/**
 * Moves every caregiver home and client location into a box of about 0.2 degrees around
 * `P0`, so travel times range from 0 to about an hour instead of always hitting the cap.
 * Deterministic; the result is still a valid schedule.
 */
export function nearMontreal(schedule: Schedule): Schedule {
  return {
    ...schedule,
    caregivers: schedule.caregivers.map((c) => ({ ...c, homeLocation: nearP0(c.homeLocation) })),
    clients: schedule.clients.map((c) => ({ ...c, location: nearP0(c.location) })),
  };
}

/**
 * Makes every caregiver an `rn` who speaks every language and is available over the whole
 * generated span, and clears every client exclusion, so most caregivers pass most filters.
 * Absences, assignments and visits stay; the result is still a valid schedule.
 */
export function openToAll(schedule: Schedule): Schedule {
  const whole: Interval = { start: instantAt(0), end: instantAt(SPAN_MIN + 480) };
  return {
    ...schedule,
    caregivers: schedule.caregivers.map((c) => ({
      ...c,
      credential: 'rn',
      languages: [...LANGUAGE_CODES],
      availability: [whole],
    })),
    clients: schedule.clients.map((c) => ({ ...c, excludedCaregiverIds: [] })),
  };
}
