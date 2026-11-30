import { describe, expect, it } from 'vitest';
import { brokenBuffers } from './buffers';
import { assignmentList } from './assignments';
import { clientLocator } from './lookup';
import { P0, P20, P21, at, caregiverAt, scheduleOf, visitAt } from './testing/fixtures';
import { travelMinutes } from './travel';
import type { Caregiver, GeoPoint, Schedule } from './types';
import fc from 'fast-check';
import { nearMontreal, openToAll, reordered, validSchedule } from './testing/arbitraries';
import { indexSchedule } from './lookup';
import type {
  GeoPoint as RefPoint,
  Id as RefId,
  Visit as RefVisit,
  Interval as RefInterval,
} from './types';
import { MINUTE_MS } from './units';

const breaksOf = (s: Schedule, cg: Caregiver = s.caregivers[0]!) =>
  brokenBuffers(assignmentList(s, cg.id), cg, clientLocator(s));

describe('fixture travel times', () => {
  it('match the values the tests rely on', () => {
    expect(travelMinutes(P0, P20)).toBe(20);
    expect(travelMinutes(P0, P21)).toBe(21);
  });
});

describe('brokenBuffers between visits', () => {
  const pair = (second: GeoPoint, gapStart = at(10), gapEnd = at(10, 20)) => {
    const cg = caregiverAt(P0);
    return scheduleOf(
      [cg],
      [visitAt('A', 'A', at(9), gapStart), visitAt('B', 'B', gapEnd, at(11))],
      { A: P0, B: second },
    );
  };

  it('does not break a gap equal to the travel time', () => {
    expect(breaksOf(pair(P20))).toEqual([]);
  });

  it('breaks a gap one minute shorter than the travel time', () => {
    expect(breaksOf(pair(P21))).toEqual([{ fromVisitId: 'A', toVisitId: 'B' }]);
  });

  it('breaks across local midnight', () => {
    const cg = caregiverAt(P0);
    const s = scheduleOf(
      [cg],
      [visitAt('A', 'A', at(-1), at(-1, 50)), visitAt('B', 'B', at(0, 5), at(0, 45))],
      { A: P0, B: P20 },
    ); // Monday 23:00-23:50, Tuesday 00:05-00:45
    expect(breaksOf(s)).toEqual([{ fromVisitId: 'A', toVisitId: 'B' }]);
  });

  it('does not check an overlapping pair', () => {
    const cg = caregiverAt(P0);
    const s = scheduleOf(
      [cg],
      [visitAt('A', 'A', at(9), at(10, 30)), visitAt('B', 'B', at(10), at(11))],
      { A: P0, B: P21 },
    );
    expect(breaksOf(s)).toEqual([]);
  });

  it('does not break touching visits of one client', () => {
    const cg = caregiverAt(P0);
    const s = scheduleOf(
      [cg],
      [visitAt('A', 'A', at(9), at(10)), visitAt('B', 'A', at(10), at(11))],
      {
        A: P21,
      },
    );
    expect(breaksOf(s)).toEqual([]);
  });

  it('checks only list neighbours', () => {
    // A 09:00-12:00, B 09:30-10:00 (overlap), C 12:00 far away: B -> C is checked, A -> C is not.
    const cg = caregiverAt(P0);
    const s = scheduleOf(
      [cg],
      [
        visitAt('A', 'A', at(9), at(12)),
        visitAt('B', 'A', at(9, 30), at(10)),
        visitAt('C', 'B', at(12), at(13)),
      ],
      { A: P0, B: P21 },
    );
    expect(breaksOf(s)).toEqual([]);
    const tight = scheduleOf(
      [cg],
      [
        visitAt('A', 'A', at(9), at(12)),
        visitAt('B', 'A', at(9, 30), at(11, 50)),
        visitAt('C', 'B', at(12), at(13)),
      ],
      { A: P0, B: P21 },
    );
    expect(breaksOf(tight)).toEqual([{ fromVisitId: 'B', toVisitId: 'C' }]);
  });
});

describe('brokenBuffers from home', () => {
  const window = { start: at(8), end: at(16) };
  const homeSchedule = (clientPoint: GeoPoint, start = at(8, 20), end = at(9)) => {
    const cg = caregiverAt(P0, [window]);
    return scheduleOf([cg], [visitAt('v', 'A', start, end)], { A: clientPoint });
  };

  it('does not break when the time from the window start equals the travel', () => {
    expect(breaksOf(homeSchedule(P20))).toEqual([]);
  });

  it('breaks when the travel is one minute longer', () => {
    expect(breaksOf(homeSchedule(P21))).toEqual([{ fromVisitId: null, toVisitId: 'v' }]);
  });

  it('gives no check to a visit outside every window', () => {
    const cg = caregiverAt(P0, [{ start: at(8), end: at(10) }]);
    const outside = scheduleOf([cg], [visitAt('v', 'A', at(10, 30), at(11))], { A: P21 });
    expect(breaksOf(outside)).toEqual([]);
    const partly = scheduleOf([cg], [visitAt('v', 'A', at(9, 30), at(10, 30))], { A: P21 });
    expect(breaksOf(partly)).toEqual([]);
  });

  it('checks only the first visit of each window, skipping a visit partly outside', () => {
    const cg = caregiverAt(P0, [
      { start: at(8), end: at(12) },
      { start: at(14), end: at(18) },
    ]);
    const s = scheduleOf(
      [cg],
      [
        visitAt('w1a', 'A', at(8, 5), at(8, 30)),
        visitAt('w1b', 'A', at(9), at(10)),
        visitAt('w2out', 'A', at(13), at(14, 5)),
        visitAt('w2a', 'A', at(14, 10), at(15, 30)),
        visitAt('w2b', 'A', at(16), at(17)),
      ],
      { A: P21 },
    );
    expect(breaksOf(s)).toEqual([
      { fromVisitId: null, toVisitId: 'w1a' },
      { fromVisitId: null, toVisitId: 'w2a' },
    ]);
  });

  it('reports a pair across two windows and the home leg of the second visit', () => {
    const cg = caregiverAt(P0, [
      { start: at(8), end: at(9, 30) },
      { start: at(9, 40), end: at(12) },
    ]);
    const s = scheduleOf(
      [cg],
      [visitAt('A', 'A', at(8), at(9, 30)), visitAt('B', 'B', at(9, 40), at(10))],
      { A: P0, B: P21 },
    );
    expect(breaksOf(s)).toEqual([
      { fromVisitId: 'A', toVisitId: 'B' },
      { fromVisitId: null, toVisitId: 'B' },
    ]);
  });
});

/** The per-visit version of the buffer check: scans every window for every visit. */
function referenceBreaks(
  list: readonly RefVisit[],
  cg: Caregiver,
  locate: (clientId: RefId) => RefPoint,
) {
  const breaks: { fromVisitId: RefId | null; toVisitId: RefId }[] = [];
  const used = new Set<RefInterval>();
  for (const [i, visit] of list.entries()) {
    const previous = list[i - 1];
    if (previous !== undefined && previous.end <= visit.start) {
      const travel = travelMinutes(locate(previous.clientId), locate(visit.clientId));
      if (visit.start - previous.end < travel * MINUTE_MS) {
        breaks.push({ fromVisitId: previous.id, toVisitId: visit.id });
      }
    }
    const window = cg.availability.find((w) => w.start <= visit.start && visit.end <= w.end);
    if (window !== undefined && !used.has(window)) {
      used.add(window);
      const travel = travelMinutes(cg.homeLocation, locate(visit.clientId));
      if (visit.start - window.start < travel * MINUTE_MS) {
        breaks.push({ fromVisitId: null, toVisitId: visit.id });
      }
    }
  }
  return breaks;
}

describe('brokenBuffers against the per-visit version', () => {
  it('finds the same breaks, whatever the order of the windows', () => {
    let withBreaks = 0;
    fc.assert(
      fc.property(
        fc.oneof(
          validSchedule(),
          validSchedule().map((s) => openToAll(nearMontreal(s))),
          validSchedule().chain(reordered),
        ),
        (s) => {
          const index = indexSchedule(s);
          for (const cg of s.caregivers) {
            const list = index.lists.get(cg.id) ?? [];
            const expected = referenceBreaks(list, cg, index.locate);
            if (expected.length > 0) withBreaks++;
            expect(brokenBuffers(list, cg, index.locate)).toEqual(expected);
          }
        },
      ),
      { numRuns: 200 },
    );
    expect(withBreaks).toBeGreaterThan(0);
  }, 30_000);
});
