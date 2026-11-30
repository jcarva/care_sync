import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { assignmentList, daySequences, previousLeg } from './assignments';
import { validSchedule } from './testing/arbitraries';
import { localDay, minutesPerWeek } from './time';
import { travelMinutes } from './travel';
import type { Caregiver, Client, Schedule, Visit } from './types';

const MIN = 60_000;
const HOME = { lat: 43.65, lon: -79.38 };
const SITE_A = { lat: 43.7, lon: -79.4 };
const SITE_B = { lat: 43.75, lon: -79.2 };

const caregiver = (availability: Caregiver['availability']): Caregiver => ({
  id: 'c',
  credential: 'rn',
  languages: ['en'],
  homeLocation: HOME,
  availability,
  attributes: [],
});

const client = (id: string, location: Client['location']): Client => ({
  id,
  location,
  requiredLanguage: null,
  preferences: [],
  excludedCaregiverIds: [],
  pastCaregiverIds: [],
});

const visit = (
  id: string,
  start: number,
  minutes: number,
  clientId = 'A',
  assignedCaregiverId: string | null = 'c',
): Visit => ({
  id,
  clientId,
  start,
  end: start + minutes * MIN,
  requiredCredential: 'psw',
  acuity: 'low',
  flexibility: 'fixed',
  serviceType: 'personal_care',
  assignedCaregiverId,
  leftOpen: null,
});

const schedule = (c: Caregiver, visits: Visit[]): Schedule => ({
  caregivers: [c],
  clients: [client('A', SITE_A), client('B', SITE_B)],
  visits,
  absences: [],
});

const DAY = Date.UTC(2027, 5, 15, 4); // Tuesday 2027-06-15 00:00 in Toronto
const at = (hour: number): number => DAY + hour * 60 * MIN;
const WINDOW = { start: at(8), end: at(16) };

describe('assignmentList', () => {
  it('lists only the caregiver visits, by start and then id', () => {
    const s = schedule(caregiver([]), [
      visit('z', at(9), 30),
      visit('a', at(10), 30),
      visit('B', at(10), 30),
      visit('other', at(9), 30, 'A', 'someone'),
      visit('open', at(9), 30, 'A', null),
    ]);
    expect(assignmentList(s, 'c').map((v) => v.id)).toEqual(['z', 'B', 'a']);
  });

  it('is empty for an unknown caregiver', () => {
    expect(assignmentList(schedule(caregiver([]), [visit('v', at(9), 30)]), 'nobody')).toEqual([]);
  });
});

describe('daySequences', () => {
  it('splits visits across local midnight even when the UTC date is the same', () => {
    // Monday 23:00-23:50 and Tuesday 00:10-01:00 in Toronto (EDT)
    const v1 = visit('v1', Date.UTC(2027, 5, 15, 3), 50);
    const v2 = visit('v2', Date.UTC(2027, 5, 15, 4, 10), 50);
    const s = schedule(caregiver([]), [v2, v1]);
    expect(assignmentList(s, 'c')).toEqual([v1, v2]);
    expect(daySequences(s, 'c')).toEqual([
      { day: '2027-06-14', visits: [v1] },
      { day: '2027-06-15', visits: [v2] },
    ]);
  });

  it('groups visits of one local day together', () => {
    const v1 = visit('v1', at(9), 30);
    const v2 = visit('v2', at(11), 30);
    expect(daySequences(schedule(caregiver([]), [v1, v2]), 'c')).toEqual([
      { day: '2027-06-15', visits: [v1, v2] },
    ]);
  });

  it('is empty without visits', () => {
    expect(daySequences(schedule(caregiver([]), []), 'c')).toEqual([]);
  });
});

describe('previousLeg', () => {
  const cg = caregiver([WINDOW]);

  it('starts at home for the first visit and at the previous client after that', () => {
    const v1 = visit('v1', at(9), 30, 'A');
    const v2 = visit('v2', at(11), 30, 'B');
    const s = schedule(cg, [v1, v2]);
    expect(previousLeg(s, v1, cg)).toEqual({
      previousVisitId: null,
      from: HOME,
      minutes: travelMinutes(HOME, SITE_A),
    });
    expect(previousLeg(s, v2, cg)).toEqual({
      previousVisitId: 'v1',
      from: SITE_A,
      minutes: travelMinutes(SITE_A, SITE_B),
    });
  });

  it('starts at home when the previous visit is in an earlier window', () => {
    const c2 = caregiver([{ start: at(0), end: at(7) }, WINDOW]);
    const early = visit('early', at(5), 30, 'A');
    const v = visit('v', at(9), 30, 'B');
    expect(previousLeg(schedule(c2, [early, v]), v, c2).previousVisitId).toBeNull();
  });

  it('starts at home when the visit is outside every window', () => {
    const before = visit('before', at(5), 30, 'A');
    const v = visit('v', at(18), 30, 'B');
    expect(previousLeg(schedule(cg, [before, v]), v, cg)).toMatchObject({
      previousVisitId: null,
      from: HOME,
    });
  });

  it('starts at home when the previous visit sticks out of the window', () => {
    const early = visit('early', at(7), 90, 'A'); // 07:00 to 08:30
    const v = visit('v', at(9), 30, 'B');
    expect(previousLeg(schedule(cg, [early, v]), v, cg).previousVisitId).toBeNull();
  });

  it('looks only at the immediate predecessor', () => {
    const inside = visit('inside', at(9), 30, 'A');
    const outside = visit('outside', at(15), 120, 'A'); // 15:00 to 17:00, sticks out of the window
    const v = visit('v', at(15) + 30 * MIN, 15, 'B');
    expect(previousLeg(schedule(cg, [inside, outside, v]), v, cg).previousVisitId).toBeNull();
  });

  it('orders visits that start together by id', () => {
    const upper = visit('B', at(9), 30, 'A');
    const lower = visit('a', at(9), 30, 'B');
    const s = schedule(cg, [lower, upper]);
    expect(previousLeg(s, upper, cg).previousVisitId).toBeNull();
    expect(previousLeg(s, lower, cg).previousVisitId).toBe('B');
  });

  it('places an unassigned candidate between two assigned visits', () => {
    const first = visit('first', at(9), 30, 'A');
    const last = visit('last', at(13), 30, 'A');
    const candidate = visit('cand', at(11), 30, 'B', null);
    const s = schedule(cg, [first, last, candidate]);
    expect(previousLeg(s, candidate, cg)).toEqual({
      previousVisitId: 'first',
      from: SITE_A,
      minutes: travelMinutes(SITE_A, SITE_B),
    });
  });

  it('never counts the visit as its own predecessor', () => {
    const v = visit('v', at(9), 30, 'A');
    expect(previousLeg(schedule(cg, [v]), v, cg).previousVisitId).toBeNull();
  });

  it('throws when the client is missing', () => {
    const v = visit('v', at(9), 30, 'nobody');
    expect(() => previousLeg(schedule(cg, [v]), v, cg)).toThrow(Error);
  });

  it('throws when the previous visit has no client', () => {
    const prev = visit('prev', at(9), 30, 'nobody');
    const v = visit('v', at(11), 30, 'A');
    expect(() => previousLeg(schedule(cg, [prev, v]), v, cg)).toThrow(Error);
  });
});

function shuffled<T>(items: readonly T[], seed: number): T[] {
  const copy = [...items];
  let state = seed + 1;
  for (let i = copy.length - 1; i > 0; i--) {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    const j = state % (i + 1);
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
}

describe('properties over generated schedules', () => {
  it('does not depend on the order of the visits', () => {
    fc.assert(
      fc.property(validSchedule(), fc.nat(), (s, seed) => {
        const other = { ...s, visits: shuffled(s.visits, seed) };
        for (const c of s.caregivers) {
          expect(assignmentList(other, c.id)).toEqual(assignmentList(s, c.id));
          expect(daySequences(other, c.id)).toEqual(daySequences(s, c.id));
          for (const v of assignmentList(s, c.id)) {
            expect(previousLeg(other, v, c)).toEqual(previousLeg(s, v, c));
          }
        }
      }),
    );
  }, 30_000);

  it('flattens day sequences to the assignment list, with ascending days of one local day each', () => {
    fc.assert(
      fc.property(validSchedule(), (s) => {
        for (const c of s.caregivers) {
          const groups = daySequences(s, c.id);
          expect(groups.flatMap((g) => g.visits)).toEqual(assignmentList(s, c.id));
          for (const [i, g] of groups.entries()) {
            for (const v of g.visits) expect(localDay(v.start)).toBe(g.day);
            if (i > 0) expect(g.day > groups[i - 1]!.day).toBe(true);
          }
        }
      }),
    );
  });

  it('leaves the schedule unchanged', () => {
    fc.assert(
      fc.property(validSchedule(), fc.nat(), fc.nat(), (s, cgPick, visitPick) => {
        const clone = structuredClone(s);
        const c = s.caregivers[cgPick % s.caregivers.length]!;
        assignmentList(s, c.id);
        daySequences(s, c.id);
        const v = s.visits[visitPick % Math.max(1, s.visits.length)];
        if (v !== undefined) {
          previousLeg(s, v, c);
          minutesPerWeek(v);
          localDay(v.start);
        }
        expect(s).toEqual(clone);
      }),
    );
  });

  it('does not write to a frozen schedule, whatever the prototype of its objects', () => {
    const freeze = <T>(value: T): T => {
      if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
        Object.freeze(value);
        for (const inner of Object.values(value)) freeze(inner);
      }
      return value;
    };
    fc.assert(
      fc.property(validSchedule(), fc.nat(), fc.nat(), (s, cgPick, visitPick) => {
        freeze(s);
        const c = s.caregivers[cgPick % s.caregivers.length]!;
        const v = s.visits[visitPick % Math.max(1, s.visits.length)];
        // A write to any frozen object throws in strict mode (modules are strict).
        assignmentList(s, c.id);
        daySequences(s, c.id);
        if (v !== undefined) {
          previousLeg(s, v, c);
          minutesPerWeek(v);
          localDay(v.start);
        }
      }),
    );
  }, 30_000);
});
