import fc from 'fast-check';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { assignmentList, previousLeg } from './assignments';
import { weeklyMinutes } from './hours';
import { nearMontreal, openToAll, reordered, validSchedule } from './testing/arbitraries';
import { P0, P15, P20, P21, at, caregiverAt, scheduleOf, visitAt } from './testing/fixtures';
import { intervalMinutes, localDay, minutesPerWeek, weekInterval, weekOf } from './time';
import { travelMinutes } from './travel';
import type { Caregiver, Id, LocalDate, Schedule, Visit } from './types';
import { MINUTE_MS } from './units';

const WEEK = '2027-06-13'; // Sunday; Tuesday 2027-06-15 is inside it
const NEXT_WEEK = '2027-06-20';
const SAT = (hour: number, minute = 0): number => at(4 * 24 + hour, minute); // Saturday 2027-06-19

describe('fixture travel times', () => {
  it('match the values the tests rely on', () => {
    expect(travelMinutes(P0, P20)).toBe(20);
    expect(travelMinutes(P0, P15)).toBe(15);
  });
});

describe('weeklyMinutes', () => {
  it('adds the travel between two visits of a day and ignores the home leg', () => {
    for (const home of [P21, P0]) {
      const s = scheduleOf(
        [caregiverAt(home)],
        [visitAt('A', 'A', at(9), at(10)), visitAt('B', 'B', at(10, 30), at(11, 30))],
        { A: P0, B: P20 },
      );
      expect(weeklyMinutes(s, 'c', WEEK)).toBe(140);
    }
  });

  it('treats ids that are property names of objects as plain keys', () => {
    const s = scheduleOf(
      [caregiverAt(P0, [], '__proto__')],
      [
        visitAt('A', 'A', at(9), at(10), '__proto__'),
        visitAt('B', 'B', at(10, 30), at(11, 30), '__proto__'),
      ],
      { A: P0, B: P20 },
    );
    expect(weeklyMinutes(s, '__proto__', WEEK)).toBe(140);
    expect(weeklyMinutes(s, 'constructor', WEEK)).toBe(0);
  });

  it('counts a visit across Saturday midnight in both weeks', () => {
    const s = scheduleOf([caregiverAt(P0)], [visitAt('A', 'A', SAT(23), SAT(25))], { A: P0 });
    expect(weeklyMinutes(s, 'c', WEEK)).toBe(60);
    expect(weeklyMinutes(s, 'c', NEXT_WEEK)).toBe(60);
  });

  it('counts the travel in the week of the day and splits the second visit', () => {
    const s = scheduleOf(
      [caregiverAt(P0)],
      [visitAt('A', 'A', SAT(21), SAT(22)), visitAt('B', 'B', SAT(22, 30), SAT(24, 30))],
      { A: P0, B: P15 },
    );
    expect(weeklyMinutes(s, 'c', WEEK)).toBe(60 + 90 + 15);
    expect(weeklyMinutes(s, 'c', NEXT_WEEK)).toBe(30);
  });

  it('names the week by any of its dates', () => {
    const s = scheduleOf([caregiverAt(P0)], [visitAt('A', 'A', at(9), at(10))], { A: P0 });
    expect(weeklyMinutes(s, 'c', '2027-06-16')).toBe(60);
    expect(weeklyMinutes(s, 'c', '2027-06-19')).toBe(60);
    expect(weeklyMinutes(s, 'c', NEXT_WEEK)).toBe(0);
  });

  it('is zero for an unknown caregiver or a caregiver without visits', () => {
    const s = scheduleOf(
      [caregiverAt(P0), caregiverAt(P0, [], 'idle')],
      [visitAt('A', 'A', at(9), at(10))],
      {
        A: P0,
      },
    );
    expect(weeklyMinutes(s, 'nobody', WEEK)).toBe(0);
    expect(weeklyMinutes(s, 'idle', WEEK)).toBe(0);
  });

  it('counts the real length of a spring-forward visit', () => {
    // 2027-03-14 01:30 to 03:30 in Toronto
    const s = scheduleOf(
      [caregiverAt(P0)],
      [visitAt('A', 'A', Date.UTC(2027, 2, 14, 6, 30), Date.UTC(2027, 2, 14, 7, 30))],
      { A: P0 },
    );
    expect(weeklyMinutes(s, 'c', '2027-03-14')).toBe(60);
  });

  it('counts no travel between visits on different local days', () => {
    const s = scheduleOf(
      [caregiverAt(P0)],
      [visitAt('A', 'A', SAT(23), SAT(23, 30)), visitAt('B', 'B', SAT(24, 30), SAT(25))],
      { A: P0, B: P20 },
    ); // Saturday 23:00-23:30, Sunday 00:30-01:00
    expect(weeklyMinutes(s, 'c', WEEK)).toBe(30);
    expect(weeklyMinutes(s, 'c', NEXT_WEEK)).toBe(30);
  });

  it('counts overlapping visits in full', () => {
    const s = scheduleOf(
      [caregiverAt(P0)],
      [visitAt('A', 'A', at(9), at(10)), visitAt('B', 'A', at(9, 30), at(10, 30))],
      { A: P0 },
    );
    expect(weeklyMinutes(s, 'c', WEEK)).toBe(120);
  });

  it('has the documented signature', () => {
    expectTypeOf(weeklyMinutes).parameters.toEqualTypeOf<[Schedule, Id, LocalDate]>();
  });
});

describe('properties over generated schedules', () => {
  const weeksOf = (s: Schedule, caregiverId: Id): LocalDate[] => {
    const weeks = new Set<LocalDate>();
    for (const v of assignmentList(s, caregiverId)) {
      for (const entry of minutesPerWeek(v)) weeks.add(entry.week);
    }
    return [...weeks];
  };

  it('adds up over the touched weeks to visit minutes plus same-day travel', () => {
    fc.assert(
      fc.property(validSchedule(), (s) => {
        for (const c of s.caregivers) {
          const list = assignmentList(s, c.id);
          const client = (id: Id) => s.clients.find((x) => x.id === id)!.location;
          let expected = list.reduce((sum, v) => sum + intervalMinutes(v), 0);
          for (const [i, a] of list.entries()) {
            const b = list[i + 1];
            if (b !== undefined && localDay(a.start) === localDay(b.start)) {
              expected += travelMinutes(client(a.clientId), client(b.clientId));
            }
          }
          const weeks = weeksOf(s, c.id);
          let total = 0;
          for (const week of weeks) {
            const value = weeklyMinutes(s, c.id, week);
            expect(Number.isSafeInteger(value) && value >= 0).toBe(true);
            expect(weekOf(week)).toBe(week);
            total += value;
          }
          expect(total).toBe(expected);
        }
      }),
    );
  }, 30_000);

  it('does not depend on the order of the input lists', () => {
    fc.assert(
      fc.property(
        validSchedule().chain((s) => fc.tuple(fc.constant(s), reordered(s))),
        ([s, other]) => {
          for (const c of s.caregivers) {
            for (const week of weeksOf(s, c.id)) {
              expect(weeklyMinutes(other, c.id, week)).toBe(weeklyMinutes(s, c.id, week));
            }
          }
        },
      ),
    );
  }, 30_000);
});

/** The version that rebuilds the list and the client map on every call. */
function referenceWeeklyMinutes(schedule: Schedule, caregiverId: Id, week: LocalDate): number {
  const bounds = weekInterval(weekOf(week));
  const list = assignmentList(schedule, caregiverId);
  const clients = new Map(schedule.clients.map((c) => [c.id, c.location]));
  let ms = 0;
  for (const v of list) {
    ms += Math.max(0, Math.min(v.end, bounds.end) - Math.max(v.start, bounds.start));
  }
  let minutes = ms / MINUTE_MS;
  for (const [i, a] of list.entries()) {
    const b = list[i + 1];
    if (b === undefined || a.start < bounds.start || a.start >= bounds.end) continue;
    if (localDay(a.start) === localDay(b.start)) {
      minutes += travelMinutes(clients.get(a.clientId)!, clients.get(b.clientId)!);
    }
  }
  return minutes;
}

describe('weeklyMinutes against the rebuilding version', () => {
  it('gives the same minutes for every caregiver and visit week', () => {
    let nonZero = 0;
    fc.assert(
      fc.property(
        fc.oneof(
          validSchedule(),
          validSchedule().map((s) => openToAll(nearMontreal(s))),
        ),
        (s) => {
          for (const cg of s.caregivers) {
            for (const v of s.visits) {
              const day = localDay(v.start);
              const expected = referenceWeeklyMinutes(s, cg.id, day);
              if (expected > 0) nonZero++;
              expect(weeklyMinutes(s, cg.id, day)).toBe(expected);
            }
          }
        },
      ),
      { numRuns: 100 },
    );
    expect(nonZero).toBeGreaterThan(0);
  }, 30_000);
});

/** The version that sorts every visit of the schedule and scans the clients each call. */
function referencePreviousLeg(schedule: Schedule, visit: Visit, cg: Caregiver) {
  const list = [...assignmentList(schedule, cg.id).filter((v) => v.id !== visit.id), visit];
  list.sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const previous = list[list.indexOf(visit) - 1];
  const window = cg.availability.find((w) => w.start <= visit.start && visit.end <= w.end);
  const target = schedule.clients.find((c) => c.id === visit.clientId)!;
  if (previous !== undefined && window !== undefined) {
    if (window.start <= previous.start && previous.end <= window.end) {
      const origin = schedule.clients.find((c) => c.id === previous.clientId)!;
      return {
        previousVisitId: previous.id,
        from: origin.location,
        minutes: travelMinutes(origin.location, target.location),
      };
    }
  }
  return {
    previousVisitId: null,
    from: cg.homeLocation,
    minutes: travelMinutes(cg.homeLocation, target.location),
  };
}

describe('previousLeg against the sorting version', () => {
  it('gives the same leg for every visit and caregiver, assigned or not', () => {
    let fromVisit = 0;
    fc.assert(
      fc.property(
        fc.oneof(
          validSchedule(),
          validSchedule().map((s) => openToAll(nearMontreal(s))),
        ),
        (s) => {
          for (const v of s.visits) {
            for (const cg of s.caregivers) {
              const expected = referencePreviousLeg(s, v, cg);
              if (expected.previousVisitId !== null) fromVisit++;
              expect(previousLeg(s, v, cg)).toEqual(expected);
            }
          }
        },
      ),
      { numRuns: 100 },
    );
    expect(fromVisit).toBeGreaterThan(0);
  }, 30_000);
});
