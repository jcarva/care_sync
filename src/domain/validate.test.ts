import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { SCHEDULE_ERRORS } from './codes';
import type { ScheduleError } from './codes';
import { MAX_INSTANT, MIN_INSTANT } from './constants';
import { compareIds } from './ids';
import { validSchedule } from './testing/arbitraries';
import type { Schedule, ScheduleIssue } from './types';
import { validateSchedule } from './validate';

type Mutable<T> = { -readonly [K in keyof T]: Mutable<T[K]> };
type Draft = Mutable<Schedule>;

const MIN = 60_000;
const T0 = Date.UTC(2027, 2, 8, 13); // Monday 2027-03-08 08:00 in Toronto

/** A hand-written valid schedule; a fresh copy on every call. */
function base(): Draft {
  return {
    caregivers: [
      {
        id: 'cg1',
        credential: 'rn',
        languages: ['en'],
        homeLocation: { lat: 43.65, lon: -79.38 },
        availability: [
          { start: T0, end: T0 + 240 * MIN },
          { start: T0 + 300 * MIN, end: T0 + 540 * MIN },
        ],
        attributes: ['pet_friendly'],
      },
      {
        id: 'cg2',
        credential: 'psw',
        languages: ['fr', 'en'],
        homeLocation: { lat: 43.7, lon: -79.4 },
        availability: [{ start: T0, end: T0 + 480 * MIN }],
        attributes: [],
      },
    ],
    clients: [
      {
        id: 'cl1',
        location: { lat: 43.66, lon: -79.39 },
        requiredLanguage: null,
        preferences: ['non_smoker'],
        excludedCaregiverIds: ['cg2'],
        pastCaregiverIds: ['cg1'],
      },
      {
        id: 'cl2',
        location: { lat: 43.67, lon: -79.4 },
        requiredLanguage: 'fr',
        preferences: [],
        excludedCaregiverIds: [],
        pastCaregiverIds: ['cg2'],
      },
    ],
    visits: [
      {
        id: 'v1',
        clientId: 'cl1',
        start: T0,
        end: T0 + 60 * MIN,
        requiredCredential: 'rn',
        acuity: 'high',
        flexibility: 'fixed',
        serviceType: 'insulin',
        assignedCaregiverId: 'cg1',
        leftOpen: null,
      },
      {
        id: 'v2',
        clientId: 'cl2',
        start: T0 + 120 * MIN,
        end: T0 + 180 * MIN,
        requiredCredential: 'psw',
        acuity: 'low',
        flexibility: 'flexible',
        serviceType: 'meal_prep',
        assignedCaregiverId: null,
        leftOpen: 'client_to_be_called',
      },
      {
        id: 'v3',
        clientId: 'cl2',
        start: T0 + 200 * MIN,
        end: T0 + 230 * MIN,
        requiredCredential: 'lpn',
        acuity: 'medium',
        flexibility: 'narrow',
        serviceType: 'wound_care',
        assignedCaregiverId: null,
        leftOpen: null,
      },
    ],
    absences: [
      { id: 'ab1', caregiverId: 'cg2', start: T0 + 60 * MIN, end: T0 + 120 * MIN, reason: 'sick' },
    ],
  };
}

const issue = (code: ScheduleError, entityId: string): ScheduleIssue => ({ code, entityId });

/** Applies `edit` to a fresh valid schedule and validates the result. */
function check(edit: (draft: Draft) => void): ScheduleIssue[] {
  const draft = base();
  edit(draft);
  return validateSchedule(draft);
}

/** Writes a value of the wrong kind where the type forbids it. */
function bad<T>(_target: T, value: unknown): T {
  return value as T;
}

describe('validateSchedule: valid input', () => {
  it('accepts a well-formed schedule', () => {
    expect(validateSchedule(base())).toEqual([]);
  });

  it('accepts an empty schedule', () => {
    expect(validateSchedule({ caregivers: [], clients: [], visits: [], absences: [] })).toEqual([]);
  });

  it('accepts locations on the inclusive bounds', () => {
    expect(
      check((s) => {
        s.caregivers[0]!.homeLocation = { lat: 90, lon: 180 };
        s.clients[0]!.location = { lat: -90, lon: -180 };
      }),
    ).toEqual([]);
  });

  it('accepts the same id in two kinds of entity', () => {
    expect(
      check((s) => {
        s.clients[0]!.id = 'cg1';
        s.visits[0]!.clientId = 'cg1';
      }),
    ).toEqual([]);
  });
});

describe('validateSchedule: intervals and instants', () => {
  it.each([
    ['equal boundaries', 0],
    ['end before start', -30],
  ])('rejects a visit with %s', (_name, length) => {
    expect(
      check((s) => {
        s.visits[0]!.end = s.visits[0]!.start + length * MIN;
      }),
    ).toEqual([issue('invalid_interval', 'v1')]);
  });

  it('rejects an absence with end not after start', () => {
    expect(
      check((s) => {
        s.absences[0]!.end = s.absences[0]!.start;
      }),
    ).toEqual([issue('invalid_interval', 'ab1')]);
  });

  it('rejects an availability window with end before start, under the caregiver id', () => {
    expect(
      check((s) => {
        s.caregivers[1]!.availability[0] = { start: T0 + 100 * MIN, end: T0 };
      }),
    ).toEqual([issue('invalid_interval', 'cg2')]);
  });

  it('accepts both ends of the supported range', () => {
    expect(
      check((s) => {
        s.visits[0]!.start = MIN_INSTANT;
        s.visits[0]!.end = MAX_INSTANT;
      }),
    ).toEqual([]);
  });

  it.each([
    ['one millisecond off a minute', T0 + 1],
    ['fractional', 1.5],
    ['NaN', Number.NaN],
    ['not a safe integer', 2 ** 53],
    ['a minute before the supported range', MIN_INSTANT - MIN],
    ['a minute after the supported range', MAX_INSTANT + MIN],
    ['a whole minute beyond the Date range', 8_640_000_000_060_000],
    ['a whole minute beyond the negative Date range', -8_640_000_000_060_000],
  ])('reports only invalid_instant for a visit start that is %s', (_name, value) => {
    expect(
      check((s) => {
        s.visits[0]!.start = value;
      }),
    ).toEqual([issue('invalid_instant', 'v1')]);
  });

  it('reports invalid_instant for an absence and a window boundary', () => {
    expect(
      check((s) => {
        s.absences[0]!.end = T0 + 90 * MIN + 5;
        s.caregivers[0]!.availability[0] = { start: T0, end: Number.POSITIVE_INFINITY };
      }),
    ).toEqual([issue('invalid_instant', 'ab1'), issue('invalid_instant', 'cg1')]);
  });
});

describe('validateSchedule: availability', () => {
  it.each([
    ['touching windows', { start: T0 + 240 * MIN, end: T0 + 300 * MIN }],
    ['overlapping windows', { start: T0 + 200 * MIN, end: T0 + 260 * MIN }],
    ['a window inside another', { start: T0 + 10 * MIN, end: T0 + 20 * MIN }],
  ])('rejects %s', (_name, extra) => {
    expect(
      check((s) => {
        s.caregivers[0]!.availability.push(extra);
      }),
    ).toEqual([issue('unnormalised_availability', 'cg1')]);
  });

  it('reports a caregiver once however many windows fail', () => {
    expect(
      check((s) => {
        s.caregivers[0]!.availability.push(
          { start: T0 + 10 * MIN, end: T0 + 20 * MIN },
          { start: T0 + 30 * MIN, end: T0 + 40 * MIN },
        );
      }),
    ).toEqual([issue('unnormalised_availability', 'cg1')]);
  });

  it('rejects two windows with the same start', () => {
    expect(
      check((s) => {
        s.caregivers[0]!.availability.push({ start: T0, end: T0 + 30 * MIN });
      }),
    ).toEqual([issue('unnormalised_availability', 'cg1')]);
  });

  it('accepts windows separated by a single minute, in any input order', () => {
    expect(
      check((s) => {
        s.caregivers[0]!.availability = [
          { start: T0 + 61 * MIN, end: T0 + 90 * MIN },
          { start: T0, end: T0 + 60 * MIN },
        ];
      }),
    ).toEqual([]);
  });

  it('does not also report overlap for a window with a bad boundary', () => {
    expect(
      check((s) => {
        s.caregivers[0]!.availability.push({ start: T0 + 10 * MIN + 1, end: T0 + 20 * MIN });
      }),
    ).toEqual([issue('invalid_instant', 'cg1')]);
  });

  it('does not depend on the order of the windows', () => {
    expect(
      check((s) => {
        s.caregivers[0]!.availability.reverse();
      }),
    ).toEqual([]);
  });
});

describe('validateSchedule: locations', () => {
  it.each([
    ['latitude above 90', { lat: 90.5, lon: 0 }],
    ['longitude below -180', { lat: 0, lon: -181 }],
    ['latitude NaN', { lat: Number.NaN, lon: 0 }],
    ['longitude infinite', { lat: 0, lon: Number.POSITIVE_INFINITY }],
  ])('rejects %s on a caregiver and on a client', (_name, point) => {
    expect(
      check((s) => {
        s.caregivers[0]!.homeLocation = point;
      }),
    ).toEqual([issue('invalid_location', 'cg1')]);
    expect(
      check((s) => {
        s.clients[1]!.location = point;
      }),
    ).toEqual([issue('invalid_location', 'cl2')]);
  });
});

describe('validateSchedule: other rules', () => {
  it('rejects a caregiver with no language', () => {
    expect(
      check((s) => {
        s.caregivers[0]!.languages = [];
      }),
    ).toEqual([issue('empty_languages', 'cg1')]);
  });

  it('rejects a left-open visit that is assigned', () => {
    expect(
      check((s) => {
        s.visits[0]!.leftOpen = 'other';
      }),
    ).toEqual([issue('left_open_but_assigned', 'v1')]);
  });

  it.each<[string, (s: Draft) => void, string]>([
    ['visit clientId', (s) => void (s.visits[0]!.clientId = 'nobody'), 'v1'],
    ['visit assignedCaregiverId', (s) => void (s.visits[0]!.assignedCaregiverId = 'nobody'), 'v1'],
    ['absence caregiverId', (s) => void (s.absences[0]!.caregiverId = 'nobody'), 'ab1'],
    [
      'client excludedCaregiverIds',
      (s) => void s.clients[0]!.excludedCaregiverIds.push('nobody'),
      'cl1',
    ],
    ['client pastCaregiverIds', (s) => void s.clients[1]!.pastCaregiverIds.push('nobody'), 'cl2'],
  ])('rejects an unknown reference in %s', (_name, edit, entityId) => {
    expect(check(edit)).toEqual([issue('unknown_reference', entityId)]);
  });

  it('does not take an id of another kind as a reference target', () => {
    expect(
      check((s) => {
        s.visits[0]!.clientId = 'cg1';
      }),
    ).toEqual([issue('unknown_reference', 'v1')]);
  });

  it.each<[string, (s: Draft) => void, string]>([
    ['caregiver', (s) => void s.caregivers.push({ ...s.caregivers[0]! }), 'cg1'],
    ['client', (s) => void s.clients.push({ ...s.clients[0]! }), 'cl1'],
    ['visit', (s) => void s.visits.push({ ...s.visits[0]! }), 'v1'],
    ['absence', (s) => void s.absences.push({ ...s.absences[0]! }), 'ab1'],
  ])('rejects a duplicate %s id once', (_name, edit, entityId) => {
    expect(check(edit)).toEqual([issue('duplicate_id', entityId)]);
  });

  it('reports a triple id once', () => {
    const found = check((s) => {
      s.visits.push({ ...s.visits[0]! }, { ...s.visits[0]! });
    });
    expect(found).toEqual([issue('duplicate_id', 'v1')]);
  });

  it.each<[string, (s: Draft) => void, string]>([
    ['caregiver credential', (s) => void (s.caregivers[0]!.credential = bad('rn', 'md')), 'cg1'],
    ['caregiver language', (s) => void s.caregivers[0]!.languages.push(bad('en', 'de')), 'cg1'],
    [
      'caregiver attribute',
      (s) => void s.caregivers[0]!.attributes.push(bad('pet_friendly', 'x')),
      'cg1',
    ],
    [
      'client required language',
      (s) => void (s.clients[1]!.requiredLanguage = bad('fr', 'de')),
      'cl2',
    ],
    [
      'client preference',
      (s) => void s.clients[0]!.preferences.push(bad('non_smoker', 'x')),
      'cl1',
    ],
    ['visit credential', (s) => void (s.visits[0]!.requiredCredential = bad('rn', 'md')), 'v1'],
    ['visit acuity', (s) => void (s.visits[0]!.acuity = bad('high', 'urgent')), 'v1'],
    ['visit flexibility', (s) => void (s.visits[0]!.flexibility = bad('fixed', 'loose')), 'v1'],
    ['visit service type', (s) => void (s.visits[0]!.serviceType = bad('insulin', 'x')), 'v1'],
    ['visit leftOpen', (s) => void (s.visits[1]!.leftOpen = bad('other', 'x')), 'v2'],
    ['absence reason', (s) => void (s.absences[0]!.reason = bad('sick', 'x')), 'ab1'],
  ])('rejects an unknown code in %s', (_name, edit, entityId) => {
    expect(check(edit)).toEqual([issue('unknown_code', entityId)]);
  });
});

describe('validateSchedule: ids named like object members', () => {
  const names = ['__proto__', 'constructor', 'toString'];
  const renamed = (): Draft => {
    const s = base();
    s.caregivers[0]!.id = names[0]!;
    s.caregivers[1]!.id = names[1]!;
    s.clients[0]!.id = names[2]!;
    s.clients[0]!.excludedCaregiverIds = [names[1]!];
    s.clients[0]!.pastCaregiverIds = [names[0]!];
    s.clients[1]!.pastCaregiverIds = [names[1]!];
    s.visits[0]!.clientId = names[2]!;
    s.visits[0]!.assignedCaregiverId = names[0]!;
    s.absences[0]!.caregiverId = names[0]!;
    return s;
  };

  it('accepts a schedule that uses them as ids', () => {
    expect(validateSchedule(renamed())).toEqual([]);
  });

  it('reports a reference to a missing "constructor"', () => {
    const s = renamed();
    s.caregivers[1]!.id = 'other';
    s.clients[0]!.excludedCaregiverIds = [];
    s.clients[1]!.pastCaregiverIds = [];
    s.visits[0]!.assignedCaregiverId = 'constructor';
    expect(validateSchedule(s)).toEqual([issue('unknown_reference', s.visits[0]!.id)]);
  });
});

describe('validateSchedule: several problems', () => {
  it('returns all of them sorted by code order, then id', () => {
    const found = check((s) => {
      s.visits[1]!.end = s.visits[1]!.start;
      s.visits[0]!.end = s.visits[0]!.start;
      s.caregivers[1]!.languages = [];
      s.caregivers[0]!.languages = [];
    });
    expect(found).toEqual([
      issue('invalid_interval', 'v1'),
      issue('invalid_interval', 'v2'),
      issue('empty_languages', 'cg1'),
      issue('empty_languages', 'cg2'),
    ]);
  });

  it('orders ids by code unit: "B" before "a"', () => {
    const found = check((s) => {
      s.caregivers[0]!.id = 'a';
      s.caregivers[1]!.id = 'B';
      s.caregivers[0]!.homeLocation = { lat: 91, lon: 0 };
      s.caregivers[1]!.homeLocation = { lat: 91, lon: 0 };
      s.clients[0]!.excludedCaregiverIds = [];
      s.clients[0]!.pastCaregiverIds = [];
      s.clients[1]!.pastCaregiverIds = [];
      s.visits[0]!.assignedCaregiverId = null;
      s.absences[0]!.caregiverId = 'B';
    });
    expect(found).toEqual([issue('invalid_location', 'B'), issue('invalid_location', 'a')]);
  });

  it('merges the same code on the same id across kinds into one entry', () => {
    const found = check((s) => {
      s.clients[0]!.id = 'cg1';
      s.visits[0]!.clientId = 'cg1';
      s.clients[0]!.location = { lat: 91, lon: 0 };
      s.caregivers[0]!.homeLocation = { lat: 91, lon: 0 };
    });
    expect(found).toEqual([issue('invalid_location', 'cg1')]);
  });
});

describe('validateSchedule: generated schedules', () => {
  it('accepts every generated schedule', () => {
    fc.assert(fc.property(validSchedule(), (s) => validateSchedule(s).length === 0));
  }, 30_000);

  it('generates varied schedules', () => {
    const samples = fc.sample(validSchedule(), { seed: 42, numRuns: 200 });
    expect(samples.some((s) => s.visits.some((v) => v.assignedCaregiverId !== null))).toBe(true);
    expect(samples.some((s) => s.visits.some((v) => v.leftOpen !== null))).toBe(true);
    expect(samples.some((s) => s.absences.length > 0)).toBe(true);
    expect(samples.some((s) => s.caregivers.some((c) => c.availability.length >= 2))).toBe(true);
    expect(samples.some((s) => s.visits.length === 0)).toBe(true);
  });

  it('generates visits inside availability, windows on the spring-forward day and non-ASCII ids', () => {
    const samples = fc.sample(validSchedule(), { seed: 42, numRuns: 200 });
    const springStart = Date.UTC(2027, 2, 14, 5);
    const springEnd = Date.UTC(2027, 2, 15, 4);
    const caregiverOf = (s: Schedule, id: string | null) => s.caregivers.find((c) => c.id === id);
    expect(
      samples.some((s) =>
        s.visits.some((v) =>
          caregiverOf(s, v.assignedCaregiverId)?.availability.some(
            (w) => w.start <= v.start && v.end <= w.end,
          ),
        ),
      ),
    ).toBe(true);
    expect(
      samples.some((s) =>
        s.caregivers.some((c) =>
          c.availability.some((w) => w.start < springEnd && springStart < w.end),
        ),
      ),
    ).toBe(true);
    const ids = samples
      .flatMap((s) => [...s.caregivers, ...s.clients, ...s.visits, ...s.absences])
      .map((e) => e.id);
    expect(
      ids.some(
        (id) => [...id].some((ch) => ch.charCodeAt(0) > 0x7f) || /[^\u0000-\u007f]/.test(id),
      ),
    ).toBe(true);
  });

  const corruptions: [ScheduleError | 'none', (s: Draft) => void][] = [
    ['none', () => {}],
    [
      'left_open_but_assigned',
      (s) => {
        s.visits.push({
          id: '\u0000open',
          clientId: s.clients[0]!.id,
          start: T0,
          end: T0 + 30 * MIN,
          requiredCredential: 'psw',
          acuity: 'low',
          flexibility: 'fixed',
          serviceType: 'personal_care',
          assignedCaregiverId: s.caregivers[0]!.id,
          leftOpen: 'other',
        });
      },
    ],
    [
      'invalid_interval',
      (s) => void s.caregivers[0]!.availability.push({ start: T0 + 10 * MIN, end: T0 + 5 * MIN }),
    ],
    ['invalid_instant', (s) => void s.caregivers[0]!.availability.push({ start: 1, end: 2 })],
    [
      'unnormalised_availability',
      (s) => {
        s.caregivers[0]!.availability.push(
          { start: T0 + 10 * MIN, end: T0 + 20 * MIN },
          { start: T0 + 15 * MIN, end: T0 + 25 * MIN },
        );
      },
    ],
    ['invalid_location', (s) => void (s.clients[0]!.location = { lat: 200, lon: 0 })],
    ['empty_languages', (s) => void (s.caregivers[0]!.languages = [])],
    ['unknown_reference', (s) => void s.clients[0]!.pastCaregiverIds.push('\u0000missing')],
    ['duplicate_id', (s) => void s.clients.push({ ...s.clients[0]! })],
    ['unknown_code', (s) => void (s.caregivers[0]!.credential = bad('rn', 'md'))],
  ];

  it('detects each injected problem, sorts the result and leaves the input untouched', () => {
    fc.assert(
      fc.property(validSchedule(), fc.constantFrom(...corruptions), (valid, [code, corrupt]) => {
        const draft = structuredClone(valid) as Draft;
        corrupt(draft);
        const snapshot = structuredClone(draft);
        const found = validateSchedule(draft);
        expect(draft).toStrictEqual(snapshot);
        if (code === 'none') expect(found).toEqual([]);
        else expect(found.map((i) => i.code)).toContain(code);
        for (let i = 1; i < found.length; i++) {
          const a = found[i - 1]!;
          const b = found[i]!;
          const order =
            SCHEDULE_ERRORS.indexOf(a.code) - SCHEDULE_ERRORS.indexOf(b.code) ||
            compareIds(a.entityId, b.entityId);
          expect(order).toBeLessThan(0);
        }
      }),
    );
  });
});
