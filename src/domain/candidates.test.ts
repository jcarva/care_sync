import fc from 'fast-check';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { checkEligibility, rankCandidates } from './candidates';
import { ELIGIBILITY_CODES, FACTORS } from './codes';
import type { EligibilityCode } from './codes';
import { CREDENTIAL_RANK, WEIGHTS } from './constants';
import { compareIds } from './ids';
import { indexSchedule } from './lookup';
import { points } from './rational';
import { score } from './scoring';
import {
  heavyWeek,
  nearMontreal,
  openToAll,
  reordered,
  validSchedule,
} from './testing/arbitraries';
import {
  P0,
  P12,
  P21,
  absenceOf,
  at,
  baseCaregiver,
  baseClient,
  baseSchedule,
  caregiverAt,
  scheduleOf,
  targetVisit,
  visitAt,
} from './testing/fixtures';
import { travelMinutes } from './travel';
import type { Id, Schedule } from './types';

const ids = (s: Schedule): Id[] => rankCandidates(s, 'x').map((c) => c.caregiverId);

describe('checkEligibility', () => {
  it('returns nothing for a caregiver who passes every filter', () => {
    expect(checkEligibility(baseSchedule(), 'x', 'k')).toEqual([]);
  });

  it('returns the failing codes in table order, without short-circuiting', () => {
    const s = baseSchedule({
      caregivers: [baseCaregiver('k', { credential: 'psw' })],
      clients: [baseClient({ excludedCaregiverIds: ['k'] })],
    });
    expect(checkEligibility(s, 'x', 'k')).toEqual(['credential', 'exclusion']);
  });

  it('throws for an unknown visit or caregiver', () => {
    expect(() => checkEligibility(baseSchedule(), 'nope', 'k')).toThrow('Unknown visit nope');
    expect(() => checkEligibility(baseSchedule(), 'x', 'nope')).toThrow('Unknown caregiver nope');
  });

  it('has the documented signature', () => {
    expectTypeOf(checkEligibility).parameters.toEqualTypeOf<[Schedule, Id, Id]>();
    expectTypeOf(rankCandidates).parameters.toEqualTypeOf<[Schedule, Id]>();
  });
});

describe('rankCandidates: who is listed', () => {
  const failing = (change: (s: Schedule) => Schedule): Schedule =>
    change(
      baseSchedule({
        caregivers: [baseCaregiver('k'), baseCaregiver('f')],
      }),
    );
  const withCaregiver = (
    s: Schedule,
    patch: Partial<Schedule['caregivers'][number]>,
  ): Schedule => ({
    ...s,
    caregivers: s.caregivers.map((c) => (c.id === 'f' ? { ...c, ...patch } : c)),
  });

  it.each<[EligibilityCode, (s: Schedule) => Schedule]>([
    ['credential', (s) => withCaregiver(s, { credential: 'psw' })],
    [
      'outside_availability',
      (s) => withCaregiver(s, { availability: [{ start: at(56), end: at(58, 30) }] }),
    ],
    ['absence', (s) => ({ ...s, absences: [absenceOf('f', at(58, 30), at(60))] })],
    [
      'language',
      (s) => ({
        ...s,
        caregivers: s.caregivers.map((c) => (c.id === 'k' ? { ...c, languages: ['en', 'fr'] } : c)),
        clients: [baseClient({ requiredLanguage: 'fr' })],
      }),
    ],
    ['exclusion', (s) => ({ ...s, clients: [baseClient({ excludedCaregiverIds: ['f'] })] })],
    [
      'overlap',
      (s) => ({ ...s, visits: [...s.visits, visitAt('o', 'X', at(58, 30), at(59, 30), 'f')] }),
    ],
  ])('omits a caregiver who fails only %s', (code, change) => {
    const s = failing(change);
    expect(checkEligibility(s, 'x', 'f')).toEqual([code]);
    expect(ids(s)).toEqual(['k']);
  });

  it('lists a caregiver who passes every filter, and an rn on a psw visit', () => {
    expect(ids(baseSchedule())).toEqual(['k']);
    const s = baseSchedule({ visits: [targetVisit({ requiredCredential: 'psw' })] });
    expect(ids(s)).toEqual(['k']);
  });

  it('lists a caregiver whose travel buffer would break', () => {
    // The previous visit ends five minutes before this one, and the trip takes longer.
    expect(travelMinutes(P21, P12)).toBeGreaterThan(5);
    const s = baseSchedule({
      clients: [baseClient(), { ...baseClient(), id: 'P', location: P21 }],
      visits: [targetVisit(), visitAt('p', 'P', at(57), at(57, 55), 'k')],
    });
    expect(ids(s)).toEqual(['k']);
  });

  it('never lists the current caregiver', () => {
    const s = baseSchedule({
      caregivers: [baseCaregiver('k'), baseCaregiver('j')],
      clients: [baseClient({ pastCaregiverIds: ['k'] })],
      visits: [targetVisit({ assignedCaregiverId: 'k' })],
    });
    expect(ids(s)).toEqual(['j']);
    expect(checkEligibility(s, 'x', 'k')).toEqual([]);
  });

  it('throws for an unknown visit', () => {
    expect(() => rankCandidates(baseSchedule(), 'nope')).toThrow('Unknown visit nope');
  });

  it('returns nothing when nobody is eligible', () => {
    expect(rankCandidates(baseSchedule({ caregivers: [] }), 'x')).toEqual([]);
  });
});

describe('rankCandidates: order and breakdown', () => {
  it('puts the higher total first and breaks ties by id in UTF-16 order', () => {
    const s = baseSchedule({
      caregivers: [baseCaregiver('a'), baseCaregiver('B'), baseCaregiver('j')],
      clients: [baseClient({ pastCaregiverIds: ['j'] })],
    });
    expect(ids(s)).toEqual(['j', 'B', 'a']);
  });

  it('breaks down the worked example into 35 + 24 + 8 + 5 = 72', () => {
    const background = [-40, -16, 8].map((h, i) => visitAt(`bg${i}`, 'X', at(h), at(h + 10), 'k'));
    const s = baseSchedule({
      caregivers: [baseCaregiver('k', { attributes: ['pet_friendly'] })],
      clients: [
        baseClient({ pastCaregiverIds: ['k'], preferences: ['pet_friendly', 'non_smoker'] }),
      ],
      visits: [targetVisit(), ...background],
    });
    const [only] = rankCandidates(s, 'x');
    expect(only).toMatchObject({ caregiverId: 'k', total: 72 });
    expect(only!.breakdown).toEqual([
      { factor: 'continuity', value: { num: 1, den: 1 }, weight: 35, points: 35 },
      { factor: 'travel', value: { num: 4, den: 5 }, weight: 30, points: 24 },
      { factor: 'preferences', value: { num: 1, den: 2 }, weight: 15, points: 8 },
      { factor: 'workload', value: { num: 1, den: 4 }, weight: 20, points: 5 },
    ]);
  });
});

describe('ids that are property names of objects', () => {
  const base = scheduleOf(
    [
      caregiverAt(P0, [{ start: at(56), end: at(66) }], '__proto__'),
      caregiverAt(P0, [{ start: at(56), end: at(66) }], 'constructor'),
    ],
    [
      visitAt('valueOf', 'toString', at(58), at(59), null, { requiredCredential: 'lpn' }),
      visitAt('other', 'toString', at(58, 30), at(59, 30), 'constructor'),
    ],
    { A: P12 },
  );
  const s: Schedule = {
    ...base,
    caregivers: base.caregivers.map((c) => ({ ...c, credential: 'rn' })),
    clients: base.clients.map((c) => ({ ...c, id: 'toString' })),
  };

  it('checks and ranks them as plain keys', () => {
    expect(checkEligibility(s, 'valueOf', '__proto__')).toEqual([]);
    expect(checkEligibility(s, 'valueOf', 'constructor')).toEqual(['overlap']);
    expect(rankCandidates(s, 'valueOf').map((c) => c.caregiverId)).toEqual(['__proto__']);
  });
});

/** Runs the check on every visit of a schedule; counts runs where some ranking has two or more candidates. */
const rich = (): fc.Arbitrary<Schedule> => validSchedule().map((s) => openToAll(nearMontreal(s)));
const schedules = (): fc.Arbitrary<Schedule> => fc.oneof(validSchedule(), rich());

const brute = (s: Schedule, visitId: Id, caregiverId: Id): EligibilityCode[] => {
  const v = s.visits.find((x) => x.id === visitId)!;
  const c = s.caregivers.find((x) => x.id === caregiverId)!;
  const client = s.clients.find((x) => x.id === v.clientId)!;
  const failed = new Set<EligibilityCode>();
  if (CREDENTIAL_RANK[c.credential] < CREDENTIAL_RANK[v.requiredCredential])
    failed.add('credential');
  if (!c.availability.some((w) => w.start <= v.start && v.end <= w.end))
    failed.add('outside_availability');
  if (s.absences.some((a) => a.caregiverId === c.id && a.start < v.end && v.start < a.end))
    failed.add('absence');
  if (client.requiredLanguage !== null && !c.languages.includes(client.requiredLanguage))
    failed.add('language');
  if (client.excludedCaregiverIds.includes(c.id)) failed.add('exclusion');
  if (
    s.visits.some(
      (w) => w.id !== v.id && w.assignedCaregiverId === c.id && w.start < v.end && v.start < w.end,
    )
  )
    failed.add('overlap');
  return ELIGIBILITY_CODES.filter((code) => failed.has(code));
};

describe('properties over generated schedules', () => {
  it('adds up the points, in lowest terms, in factor order', () => {
    let multi = 0;
    fc.assert(
      fc.property(schedules(), (s) => {
        for (const v of s.visits) {
          const ranked = rankCandidates(s, v.id);
          if (ranked.length >= 2) multi++;
          for (const c of ranked) {
            expect(c.breakdown.map((f) => f.factor)).toEqual([...FACTORS]);
            expect(c.total).toBe(c.breakdown.reduce((sum, f) => sum + f.points, 0));
            for (const f of c.breakdown) {
              expect(f.weight).toBe(WEIGHTS[f.factor]);
              expect(Number.isInteger(f.points)).toBe(true);
              expect(f.points).toBeGreaterThanOrEqual(0);
              expect(f.points).toBeLessThanOrEqual(f.weight);
              const { num, den } = f.value;
              expect(num).toBeGreaterThanOrEqual(0);
              expect(num).toBeLessThanOrEqual(den);
              expect(den).toBeGreaterThanOrEqual(1);
              let [a, b] = [num, den];
              while (b !== 0) [a, b] = [b, a % b];
              expect(a).toBe(1);
              const exact =
                (2n * BigInt(f.weight) * BigInt(num) + BigInt(den)) / (2n * BigInt(den));
              expect(f.points).toBe(Number(exact));
              expect(f.points).toBe(points(f.weight, f.value));
            }
          }
        }
      }),
      { numRuns: 100 },
    );
    expect(multi).toBeGreaterThan(0);
  }, 30_000);

  it('lists exactly the eligible caregivers other than the current one', () => {
    let multi = 0;
    fc.assert(
      fc.property(schedules(), (s) => {
        for (const v of s.visits) {
          const ranked = rankCandidates(s, v.id);
          if (ranked.length >= 2) multi++;
          const expected = s.caregivers
            .filter(
              (c) => c.id !== v.assignedCaregiverId && checkEligibility(s, v.id, c.id).length === 0,
            )
            .map((c) => c.id);
          expect(ranked.map((c) => c.caregiverId).sort()).toEqual(expected.sort());
          expect(ranked.some((c) => c.caregiverId === v.assignedCaregiverId)).toBe(false);
        }
      }),
      { numRuns: 100 },
    );
    expect(multi).toBeGreaterThan(0);
  }, 30_000);

  it('agrees with a brute-force check of the six rules', () => {
    let nonEmpty = 0;
    fc.assert(
      fc.property(schedules(), (s) => {
        for (const v of s.visits) {
          for (const c of s.caregivers) {
            const expected = brute(s, v.id, c.id);
            if (expected.length > 0) nonEmpty++;
            expect(checkEligibility(s, v.id, c.id)).toEqual(expected);
          }
        }
      }),
      { numRuns: 100 },
    );
    expect(nonEmpty).toBeGreaterThan(0);
  }, 30_000);

  it('sorts by total descending, then by id ascending', () => {
    let multi = 0;
    fc.assert(
      fc.property(schedules(), (s) => {
        for (const v of s.visits) {
          const ranked = rankCandidates(s, v.id);
          if (ranked.length >= 2) multi++;
          for (let i = 1; i < ranked.length; i++) {
            const [a, b] = [ranked[i - 1]!, ranked[i]!];
            expect(a.total).toBeGreaterThanOrEqual(b.total);
            if (a.total === b.total)
              expect(compareIds(a.caregiverId, b.caregiverId)).toBeLessThan(0);
          }
        }
      }),
      { numRuns: 100 },
    );
    expect(multi).toBeGreaterThan(0);
  }, 30_000);

  it('keeps the score and the candidate set whatever the flags say', () => {
    let flagged = 0;
    fc.assert(
      fc.property(fc.oneof(schedules(), heavyWeek()), (s) => {
        const index = indexSchedule(s);
        for (const v of s.visits) {
          const ranked = rankCandidates(s, v.id);
          const expected = s.caregivers
            .filter(
              (c) => c.id !== v.assignedCaregiverId && checkEligibility(s, v.id, c.id).length === 0,
            )
            .map((c) => c.id);
          expect(ranked.map((c) => c.caregiverId).sort()).toEqual(expected.sort());
          for (const c of ranked) {
            if (c.flags.length > 0) flagged++;
            const { total, breakdown } = score(index, v, index.caregivers.get(c.caregiverId)!);
            expect({ total: c.total, breakdown: c.breakdown }).toEqual({ total, breakdown });
            expect(c.total).toBe(c.breakdown.reduce((sum, f) => sum + f.points, 0));
          }
          for (let i = 1; i < ranked.length; i++) {
            const [a, b] = [ranked[i - 1]!, ranked[i]!];
            expect(
              a.total > b.total ||
                (a.total === b.total && compareIds(a.caregiverId, b.caregiverId) < 0),
            ).toBe(true);
          }
        }
      }),
      { numRuns: 100 },
    );
    expect(flagged).toBeGreaterThan(0);
  }, 30_000);

  it('gives the same result twice and on a deep copy', () => {
    let multi = 0;
    fc.assert(
      fc.property(schedules(), (s) => {
        const copy = structuredClone(s);
        for (const v of s.visits) {
          const first = rankCandidates(s, v.id);
          if (first.length >= 2) multi++;
          expect(rankCandidates(s, v.id)).toEqual(first);
          expect(rankCandidates(copy, v.id)).toEqual(first);
        }
      }),
      { numRuns: 100 },
    );
    expect(multi).toBeGreaterThan(0);
  }, 30_000);

  it('does not depend on the order of the input lists', () => {
    let multi = 0;
    fc.assert(
      fc.property(
        schedules().chain((s) => fc.tuple(fc.constant(s), reordered(s))),
        ([s, other]) => {
          for (const v of s.visits) {
            const ranked = rankCandidates(s, v.id);
            if (ranked.length >= 2) multi++;
            expect(rankCandidates(other, v.id)).toEqual(ranked);
            for (const c of s.caregivers) {
              expect(checkEligibility(other, v.id, c.id)).toEqual(checkEligibility(s, v.id, c.id));
            }
          }
        },
      ),
      { numRuns: 100 },
    );
    expect(multi).toBeGreaterThan(0);
  }, 30_000);
});
