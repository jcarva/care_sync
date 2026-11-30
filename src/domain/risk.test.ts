import fc from 'fast-check';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { RISK_REASONS } from './codes';
import type { RiskReason } from './codes';
import { MIN_INSTANT } from './constants';
import { atRisk, uncovered } from './risk';
import { P0, P20, P21, absenceOf, at, caregiverAt, scheduleOf, visitAt } from './testing/fixtures';
import { compareIds } from './ids';
import {
  nearMontreal,
  openToAll,
  reordered,
  supportedInstant,
  validSchedule,
} from './testing/arbitraries';
import { travelMinutes } from './travel';
import type { AtRiskVisit, Id, Instant, Schedule, Visit } from './types';
import { MINUTE_MS } from './units';

const reasonsOf = (s: Schedule): Record<Id, readonly RiskReason[]> =>
  Object.fromEntries(atRisk(s).map((e) => [e.visitId, e.reasons]));

describe('fixture travel times', () => {
  it('match the values the tests rely on', () => {
    expect(travelMinutes(P0, P20)).toBe(20);
    expect(travelMinutes(P0, P21)).toBe(21);
  });
});

describe('atRisk: travel buffer', () => {
  const pair = (second: typeof P20, owner = 'c') =>
    scheduleOf(
      [caregiverAt(P0), caregiverAt(P0, [], 'other')],
      [visitAt('A', 'A', at(9), at(10)), visitAt('B', 'B', at(10, 20), at(11), owner)],
      { A: P0, B: second },
    );

  it('is clear when the travel fits exactly', () => {
    expect(atRisk(pair(P20))).toEqual([]);
  });

  it('marks both visits of a pair whose travel does not fit', () => {
    expect(atRisk(pair(P21))).toEqual([
      { visitId: 'A', reasons: ['travel_buffer'] },
      { visitId: 'B', reasons: ['travel_buffer'] },
    ]);
  });

  it('clears when either visit goes to another caregiver', () => {
    expect(atRisk(pair(P21, 'other'))).toEqual([]);
    const moveA = pair(P21);
    expect(
      atRisk({
        ...moveA,
        visits: moveA.visits.map((v) =>
          v.id === 'A' ? { ...v, assignedCaregiverId: 'other' } : v,
        ),
      }),
    ).toEqual([]);
  });

  it('marks the first visit of a window when the home leg does not fit', () => {
    const at820 = (point: typeof P20) =>
      scheduleOf(
        [caregiverAt(P0, [{ start: at(8), end: at(16) }])],
        [visitAt('v', 'A', at(8, 20), at(9))],
        { A: point },
      );
    expect(atRisk(at820(P20))).toEqual([]);
    expect(atRisk(at820(P21))).toEqual([{ visitId: 'v', reasons: ['travel_buffer'] }]);
  });
});

describe('atRisk: overlap', () => {
  const overlapping = (firstOwner = 'c', secondOwner = 'c') =>
    scheduleOf(
      [caregiverAt(P0), caregiverAt(P0, [], 'other')],
      [
        visitAt('A', 'A', at(9), at(10, 30), firstOwner),
        visitAt('B', 'B', at(10), at(11), secondOwner),
      ],
      { A: P0, B: P21 },
    );

  it('marks both visits with overlap only, however far apart the clients are', () => {
    expect(atRisk(overlapping())).toEqual([
      { visitId: 'A', reasons: ['overlap'] },
      { visitId: 'B', reasons: ['overlap'] },
    ]);
  });

  it('clears for both when either visit is reassigned', () => {
    expect(atRisk(overlapping('other'))).toEqual([]);
    expect(atRisk(overlapping('c', 'other'))).toEqual([]);
  });

  it('finds an overlap between visits that are not neighbours', () => {
    const s = scheduleOf(
      [caregiverAt(P0)],
      [
        visitAt('A', 'A', at(9), at(12)),
        visitAt('B', 'A', at(9, 30), at(10)),
        visitAt('C', 'A', at(11), at(11, 30)),
      ],
      { A: P0 },
    );
    expect(reasonsOf(s)).toEqual({ A: ['overlap'], B: ['overlap'], C: ['overlap'] });
  });

  it('does not count visits that only touch', () => {
    const s = scheduleOf(
      [caregiverAt(P0)],
      [visitAt('A', 'A', at(9), at(10)), visitAt('B', 'A', at(10), at(11))],
      { A: P0 },
    );
    expect(atRisk(s)).toEqual([]);
  });
});

describe('atRisk: absence', () => {
  const withAbsence = (owner = 'c', absenceEnd = at(12)) =>
    scheduleOf(
      [caregiverAt(P0), caregiverAt(P0, [], 'other')],
      [visitAt('v', 'A', at(9), at(10), owner)],
      { A: P0 },
      [absenceOf('c', at(8), absenceEnd)],
    );

  it('marks a visit that overlaps an absence of its caregiver', () => {
    expect(atRisk(withAbsence())).toEqual([{ visitId: 'v', reasons: ['absence'] }]);
  });

  it('clears when the visit goes to a caregiver without an absence', () => {
    expect(atRisk(withAbsence('other'))).toEqual([]);
  });

  it('treats an absence ending at the visit start as no overlap', () => {
    expect(atRisk(withAbsence('c', at(9)))).toEqual([]);
  });
});

describe('atRisk: reasons and order', () => {
  it('gives each reason once, in registry order', () => {
    const s = scheduleOf(
      [caregiverAt(P0)],
      [
        visitAt('A', 'A', at(9), at(10, 30)),
        visitAt('B', 'B', at(10), at(11)),
        visitAt('C', 'A', at(11, 5), at(12)),
        visitAt('D', 'A', at(12, 5), at(13)),
      ],
      { A: P0, B: P21 },
      [absenceOf('c', at(10, 40), at(10, 45))],
    );
    expect(reasonsOf(s)).toEqual({
      A: ['overlap'],
      B: ['absence', 'overlap', 'travel_buffer'],
      C: ['travel_buffer'],
    });
  });

  it('sorts by visit id with the id comparator', () => {
    const s = scheduleOf(
      [caregiverAt(P0)],
      [visitAt('a', 'A', at(9), at(10)), visitAt('B', 'A', at(9), at(10))],
      { A: P0 },
    );
    expect(atRisk(s).map((e) => e.visitId)).toEqual(['B', 'a']);
  });

  it('never reports an unassigned visit', () => {
    const s = scheduleOf(
      [caregiverAt(P0)],
      [visitAt('open', 'A', at(9), at(10), null), visitAt('v', 'A', at(9), at(10))],
      { A: P0 },
      [absenceOf('c', at(8), at(12))],
    );
    expect(atRisk(s).map((e) => e.visitId)).toEqual(['v']);
  });

  it('throws for a visit assigned to an unknown caregiver', () => {
    const s = scheduleOf([caregiverAt(P0)], [visitAt('v', 'A', at(9), at(10), 'ghost')], { A: P0 });
    expect(() => atRisk(s)).toThrow(Error);
  });

  it('has the documented signatures', () => {
    expectTypeOf(atRisk).parameters.toEqualTypeOf<[Schedule]>();
    expectTypeOf(atRisk).returns.toEqualTypeOf<AtRiskVisit[]>();
    expectTypeOf(uncovered).parameters.toEqualTypeOf<[Schedule, Instant]>();
    expectTypeOf(uncovered).returns.toEqualTypeOf<Id[]>();
  });
});

describe('uncovered', () => {
  const base = (visits: Visit[]) =>
    scheduleOf([caregiverAt(P0)], visits, { A: P0 }, [absenceOf('c', at(0), at(1))]);

  it('includes a visit starting at now and excludes one starting a minute before', () => {
    const s = base([visitAt('open', 'A', at(9), at(10), null)]);
    expect(uncovered(s, at(9))).toEqual(['open']);
    expect(uncovered(s, at(9, 1))).toEqual([]);
  });

  it('excludes a left-open visit and an assigned visit that is not at risk', () => {
    const s = base([
      visitAt('left', 'A', at(9), at(10), null, { leftOpen: 'client_to_be_called' }),
      visitAt('fine', 'A', at(11), at(12)),
    ]);
    expect(uncovered(s, MIN_INSTANT)).toEqual([]);
  });

  it('includes an assigned visit at risk', () => {
    const s = base([visitAt('risky', 'A', at(0, 30), at(0, 45))]);
    expect(uncovered(s, MIN_INSTANT)).toEqual(['risky']);
  });

  it('orders by acuity, then start, then id', () => {
    const open = (id: string, hour: number, acuity: Visit['acuity']) =>
      visitAt(id, 'A', at(hour), at(hour, 30), null, { acuity });
    const s = base([
      open('medEarly', 9, 'medium'),
      open('highLate', 15, 'high'),
      open('lowEarly', 8, 'low'),
      open('medLaterB', 10, 'medium'),
      open('medLatera', 10, 'medium'),
    ]);
    expect(uncovered(s, MIN_INSTANT)).toEqual([
      'highLate',
      'medEarly',
      'medLaterB',
      'medLatera',
      'lowEarly',
    ]);
  });
});

describe('atRisk: overlap in one pass', () => {
  const overlapIds = (visits: Visit[]): Id[] =>
    atRisk(scheduleOf([caregiverAt(P0)], visits, { A: P0 }))
      .filter((e) => e.reasons.includes('overlap'))
      .map((e) => e.visitId);

  it('marks a long visit and the four short ones it contains', () => {
    expect(
      overlapIds([
        visitAt('long', 'A', at(9), at(14)),
        visitAt('s1', 'A', at(9, 30), at(10)),
        visitAt('s2', 'A', at(10, 30), at(11)),
        visitAt('s3', 'A', at(11, 30), at(12)),
        visitAt('s4', 'A', at(12, 30), at(13)),
      ]),
    ).toEqual(['long', 's1', 's2', 's3', 's4']);
  });

  it('marks a visit that only overlaps an earlier, longer visit than its neighbour', () => {
    expect(
      overlapIds([
        visitAt('a', 'A', at(9), at(12)),
        visitAt('b', 'A', at(9, 30), at(10)),
        visitAt('c', 'A', at(11), at(11, 30)),
      ]),
    ).toEqual(['a', 'b', 'c']);
  });

  it('marks nothing in a chain of touching visits', () => {
    expect(
      overlapIds([
        visitAt('a', 'A', at(9), at(10)),
        visitAt('b', 'A', at(10), at(11)),
        visitAt('c', 'A', at(11), at(12)),
      ]),
    ).toEqual([]);
  });
});

describe('atRisk: overlapping absences', () => {
  it('merges two overlapping absences and treats a touching visit as clear', () => {
    const s = scheduleOf(
      [caregiverAt(P0)],
      [visitAt('inside', 'A', at(10, 30), at(11)), visitAt('touching', 'A', at(11), at(12))],
      { A: P0 },
      [absenceOf('c', at(8), at(10)), absenceOf('c', at(9), at(11))],
    );
    expect(reasonsOf(s)).toEqual({ inside: ['absence'] });
  });
});

describe('atRisk and uncovered with ids that are property names of objects', () => {
  it('handles caregivers, clients and visits named like prototype members', () => {
    const base = scheduleOf(
      [caregiverAt(P0, [], '__proto__'), caregiverAt(P0, [], 'constructor')],
      [
        visitAt('valueOf', 'toString', at(9), at(10), '__proto__'),
        visitAt('v2', 'toString', at(9, 30), at(10, 30), '__proto__'),
        visitAt('v3', 'toString', at(9), at(10), 'constructor'),
        visitAt('open', 'toString', at(12), at(13), null),
      ],
      { A: P0 },
      [absenceOf('constructor', at(9, 30), at(9, 45))],
    );
    const s: Schedule = {
      ...base,
      clients: base.clients.map((c) => ({ ...c, id: 'toString' })),
    };
    expect(reasonsOf(s)).toEqual({
      valueOf: ['overlap'],
      v2: ['overlap'],
      v3: ['absence'],
    });
    expect(uncovered(s, MIN_INSTANT)).toEqual(['v3', 'valueOf', 'v2', 'open']);
  });
});

describe('properties over generated schedules', () => {
  it('lists assigned visits only, by id, with ordered distinct reasons', () => {
    fc.assert(
      fc.property(validSchedule(), (s) => {
        const assigned = new Set(
          s.visits.filter((v) => v.assignedCaregiverId !== null).map((v) => v.id),
        );
        const result = atRisk(s);
        for (const [i, entry] of result.entries()) {
          expect(assigned.has(entry.visitId)).toBe(true);
          if (i > 0) expect(result[i - 1]!.visitId < entry.visitId).toBe(true);
          expect(entry.reasons.length).toBeGreaterThan(0);
          const ranks = entry.reasons.map((r) => RISK_REASONS.indexOf(r));
          expect(ranks.every((r, k) => k === 0 || ranks[k - 1]! < r)).toBe(true);
        }
      }),
    );
  }, 30_000);

  it('agrees with a pairwise check for absence and overlap', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          validSchedule(),
          validSchedule().map((x) => openToAll(nearMontreal(x))),
        ),
        (s) => {
          const assigned = s.visits.filter((v) => v.assignedCaregiverId !== null);
          const expectedAbsence = assigned
            .filter((v) =>
              s.absences.some(
                (a) =>
                  a.caregiverId === v.assignedCaregiverId && a.start < v.end && v.start < a.end,
              ),
            )
            .map((v) => v.id)
            .sort();
          const expectedOverlap = assigned
            .filter((v) =>
              assigned.some(
                (w) =>
                  w !== v &&
                  w.assignedCaregiverId === v.assignedCaregiverId &&
                  w.start < v.end &&
                  v.start < w.end,
              ),
            )
            .map((v) => v.id)
            .sort();
          const result = atRisk(s);
          const carrying = (reason: RiskReason) =>
            result
              .filter((e) => e.reasons.includes(reason))
              .map((e) => e.visitId)
              .sort();
          expect(carrying('absence')).toEqual(expectedAbsence);
          expect(carrying('overlap')).toEqual(expectedOverlap);
        },
      ),
    );
  }, 30_000);

  it('has no travel_buffer when every location is the same point', () => {
    fc.assert(
      fc.property(validSchedule(), (s) => {
        const flat: Schedule = {
          ...s,
          caregivers: s.caregivers.map((c) => ({ ...c, homeLocation: P0 })),
          clients: s.clients.map((c) => ({ ...c, location: P0 })),
        };
        const strip = (list: AtRiskVisit[]) =>
          list
            .map((e) => ({ ...e, reasons: e.reasons.filter((r) => r !== 'travel_buffer') }))
            .filter((e) => e.reasons.length > 0);
        const flatResult = atRisk(flat);
        expect(flatResult.some((e) => e.reasons.includes('travel_buffer'))).toBe(false);
        expect(flatResult).toEqual(strip(atRisk(s)));
      }),
    );
  }, 30_000);

  it('does not depend on the order of the input lists', () => {
    fc.assert(
      fc.property(
        validSchedule().chain((s) => fc.tuple(fc.constant(s), reordered(s), supportedInstant())),
        ([s, other, now]) => {
          expect(atRisk(other)).toEqual(atRisk(s));
          expect(uncovered(other, now)).toEqual(uncovered(s, now));
        },
      ),
    );
  }, 30_000);

  it('filters by now, keeps priority order and covers the right visits', () => {
    fc.assert(
      fc.property(
        validSchedule().chain((s) =>
          fc.tuple(
            fc.constant(s),
            fc.oneof(
              supportedInstant(),
              fc.constantFrom(
                ...s.visits.flatMap((v) => [v.start - MINUTE_MS, v.start, v.start + MINUTE_MS]),
                at(9),
              ),
            ),
          ),
        ),
        ([s, now]) => {
          const all = uncovered(s, MIN_INSTANT);
          const byId = new Map(s.visits.map((v) => [v.id, v]));
          const result = uncovered(s, now);
          expect(result).toEqual(all.filter((id) => byId.get(id)!.start >= now));
          const risky = new Set(atRisk(s).map((e) => e.visitId));
          const expected = s.visits
            .filter((v) => (v.assignedCaregiverId === null ? v.leftOpen === null : risky.has(v.id)))
            .map((v) => v.id);
          expect([...all].sort()).toEqual([...expected].sort());
          const rank = { high: 3, medium: 2, low: 1 } as const;
          for (let i = 1; i < all.length; i++) {
            const a = byId.get(all[i - 1]!)!;
            const b = byId.get(all[i]!)!;
            const key = (v: Visit) => [-rank[v.acuity], v.start];
            const [ka, kb] = [key(a), key(b)];
            const ordered =
              ka[0]! < kb[0]! ||
              (ka[0] === kb[0] &&
                (ka[1]! < kb[1]! || (ka[1] === kb[1] && compareIds(a.id, b.id) < 0)));
            expect(ordered).toBe(true);
          }
        },
      ),
    );
  }, 30_000);
});
