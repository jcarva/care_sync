import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { checkAssignment, rankCandidates } from './candidates';
import { flagsFor } from './guardrail';
import { weeklyMinutes } from './hours';
import { indexSchedule } from './lookup';
import { heavyWeek, nearMontreal, openToAll, validSchedule } from './testing/arbitraries';
import {
  NEXT_SUNDAY,
  P0,
  SUNDAY,
  X_START,
  at,
  backgroundVisits,
  baseCaregiver,
  baseClient,
  baseSchedule,
  targetVisit,
  visitAt,
} from './testing/fixtures';
import { minutesPerWeek } from './time';
import type { Id, Schedule } from './types';
import { MINUTE_MS } from './units';

const WEEK = '2027-06-13';
const NEXT_WEEK = '2027-06-20';

const flagsOf = (s: Schedule, visitId: Id = 'x', caregiverId: Id = 'k') => {
  const index = indexSchedule(s);
  return flagsFor(index, index.visits.get(visitId)!, index.caregivers.get(caregiverId)!);
};

/** The baseline schedule with `k` already holding the given visits. */
const withBackground = (lengths: number[], firstDayAt = SUNDAY, targetMinutes = 180) =>
  baseSchedule({
    visits: [
      targetVisit({ end: X_START + targetMinutes * MINUTE_MS }),
      ...backgroundVisits(lengths, firstDayAt),
    ],
  });

describe('over 40 hours: the weekly limit', () => {
  it('flags 38 hours plus a 3 hour visit', () => {
    const s = withBackground([570, 570, 570, 570]);
    expect(weeklyMinutes(s, 'k', WEEK)).toBe(2280);
    expect(flagsOf(s)).toEqual(['over_40h']);
    expect(rankCandidates(s, 'x')).toMatchObject([{ caregiverId: 'k', flags: ['over_40h'] }]);
  });

  it('does not flag exactly 40 hours', () => {
    const s = withBackground([555, 555, 555, 555]);
    expect(weeklyMinutes(s, 'k', WEEK)).toBe(2220);
    expect(flagsOf(s)).toEqual([]);
    expect(rankCandidates(s, 'x')).toMatchObject([{ caregiverId: 'k', flags: [] }]);
  });

  it('does not flag 36 hours plus a 3 hour visit', () => {
    const s = withBackground([540, 540, 540, 540]);
    expect(weeklyMinutes(s, 'k', WEEK)).toBe(2160);
    expect(flagsOf(s)).toEqual([]);
  });

  it('flags any further visit once the week is already above the limit', () => {
    const over = withBackground([601, 600, 600, 600]);
    const oneMinute = {
      ...over,
      visits: over.visits.map((v) => (v.id === 'x' ? { ...v, end: v.start + MINUTE_MS } : v)),
    };
    expect(weeklyMinutes(oneMinute, 'k', WEEK)).toBe(2401);
    expect(flagsOf(oneMinute)).toEqual(['over_40h']);

    const previous = {
      ...oneMinute,
      visits: [targetVisit(), ...backgroundVisits([601, 600, 600, 600], at(-48 - 168))].map((v) =>
        v.id === 'x' ? { ...v, end: v.start + MINUTE_MS } : v,
      ),
    };
    expect(weeklyMinutes(previous, 'k', '2027-06-06')).toBe(2401);
    expect(weeklyMinutes(previous, 'k', WEEK)).toBe(0);
    expect(flagsOf(previous)).toEqual([]);
  });

  it('does not count the visit twice for the caregiver who already holds it', () => {
    const s = withBackground([585, 585, 585, 585], SUNDAY, 60);
    const held = {
      ...s,
      visits: s.visits.map((v) => (v.id === 'x' ? { ...v, assignedCaregiverId: 'k' } : v)),
    };
    expect(weeklyMinutes(held, 'k', WEEK)).toBe(2400);
    expect(flagsOf(held)).toEqual([]);
    expect(checkAssignment(held, X_START, 'x', 'k').warnings).toEqual([]);
  });
});

describe('over 40 hours: a visit across the week boundary', () => {
  // Saturday 22:00 to Sunday 01:00: 120 minutes in the first week, 60 in the next.
  const crossing = (first: number[], second: number[]): Schedule => {
    const target = visitAt('x', 'X', at(118), at(121), null, { requiredCredential: 'lpn' });
    return baseSchedule({
      caregivers: [baseCaregiver('k', { availability: [{ start: at(116), end: at(122) }] })],
      visits: [
        target,
        ...backgroundVisits(first, SUNDAY, 'a'),
        ...backgroundVisits(second, at(120 + 24), 'b'),
      ],
    });
  };

  it('counts only the part inside each week', () => {
    const exact = crossing([570, 570, 570, 570], []);
    expect(weeklyMinutes(exact, 'k', WEEK)).toBe(2280);
    expect(flagsOf(exact)).toEqual([]); // 2280 + 120 = 2400, although 2280 + 180 > 2400
    expect(flagsOf(crossing([570, 570, 570, 571], []))).toEqual(['over_40h']);
  });

  it('checks the later week too', () => {
    const later = crossing([], [585, 585, 585, 586]);
    expect(weeklyMinutes(later, 'k', NEXT_WEEK)).toBe(2341);
    expect(flagsOf(later)).toEqual(['over_40h']);
    const exact = crossing([], [585, 585, 585, 585]);
    expect(weeklyMinutes(exact, 'k', NEXT_WEEK)).toBe(2340);
    expect(flagsOf(exact)).toEqual([]);
  });

  it('does not touch the next week when the visit ends exactly at the boundary', () => {
    const target = visitAt('x', 'X', at(118), NEXT_SUNDAY, null, { requiredCredential: 'lpn' });
    const s = baseSchedule({
      visits: [target, ...backgroundVisits([700, 700, 700, 700], at(120 + 24), 'b')],
    });
    expect(weeklyMinutes(s, 'k', NEXT_WEEK)).toBe(2800);
    expect(flagsOf(s)).toEqual([]);
  });
});

describe('over 40 hours: travel legs of the new placement', () => {
  const between = (lengths: number[]): Schedule => {
    const day = at(48); // Thursday 00:00
    return baseSchedule({
      clients: [baseClient(), { ...baseClient(), id: 'Q', location: P0 }],
      visits: [
        targetVisit(),
        visitAt('a', 'Q', day + 480 * MINUTE_MS, day + 540 * MINUTE_MS, 'k'),
        visitAt('b', 'Q', day + 720 * MINUTE_MS, day + 780 * MINUTE_MS, 'k'),
        ...backgroundVisits(lengths, SUNDAY),
      ],
    });
  };

  it('replaces the leg between the neighbours by the two new legs', () => {
    const fits = between([549, 549, 549, 549]);
    expect(weeklyMinutes(fits, 'k', WEEK)).toBe(2316);
    expect(flagsOf(fits)).toEqual([]); // 2196 + 60 + 60 + 60 + 12 + 12 = 2400
    const over = between([550, 549, 549, 549]);
    expect(weeklyMinutes(over, 'k', WEEK)).toBe(2317);
    expect(flagsOf(over)).toEqual(['over_40h']);
  });
});

describe('flags and eligibility', () => {
  it('lists a flagged caregiver, ranks by the score alone and keeps the score unchanged', () => {
    const base = withBackground([570, 570, 570, 570]);
    const s = { ...base, caregivers: [baseCaregiver('k'), baseCaregiver('j')] };
    const ranked = rankCandidates(s, 'x');
    expect(ranked.map((c) => [c.caregiverId, c.flags])).toEqual([
      ['j', []],
      ['k', ['over_40h']],
    ]);
    const [j, k] = ranked;
    expect(j!.total).toBeGreaterThan(k!.total);
    expect(k!.total).toBe(k!.breakdown.reduce((sum, f) => sum + f.points, 0));
  });
});

describe('properties over generated schedules', () => {
  const schedules = (): fc.Arbitrary<Schedule> =>
    fc.oneof(
      validSchedule(),
      validSchedule().map((s) => openToAll(nearMontreal(s))),
      heavyWeek(),
    );

  it('flags exactly when a week the visit touches ends above 2400 minutes', () => {
    let flagged = 0;
    let unflagged = 0;
    fc.assert(
      fc.property(heavyWeek(), (s) => {
        for (const v of s.visits) {
          for (const c of s.caregivers) {
            const placed: Schedule = {
              ...s,
              visits: s.visits.map((x) =>
                x.id === v.id ? { ...x, assignedCaregiverId: c.id } : x,
              ),
            };
            const expected = minutesPerWeek(v).some(
              (w) => weeklyMinutes(placed, c.id, w.week) > 2400,
            );
            if (expected) flagged++;
            else unflagged++;
            expect(checkAssignment(s, v.start, v.id, c.id).warnings.includes('over_40h')).toBe(
              expected,
            );
          }
        }
      }),
      { numRuns: 50 },
    );
    expect(flagged).toBeGreaterThan(0);
    expect(unflagged).toBeGreaterThan(0);
  }, 30_000);

  it('agrees with the reference on generic schedules', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          validSchedule(),
          validSchedule().map((s) => openToAll(nearMontreal(s))),
        ),
        (s) => {
          for (const v of s.visits) {
            for (const c of s.caregivers) {
              const placed: Schedule = {
                ...s,
                visits: s.visits.map((x) =>
                  x.id === v.id ? { ...x, assignedCaregiverId: c.id } : x,
                ),
              };
              const expected = minutesPerWeek(v).some(
                (w) => weeklyMinutes(placed, c.id, w.week) > 2400,
              );
              expect(checkAssignment(s, v.start, v.id, c.id).warnings.includes('over_40h')).toBe(
                expected,
              );
            }
          }
        },
      ),
      { numRuns: 100 },
    );
  }, 30_000);

  it('gives every candidate the flag the manual check reports', () => {
    let seen = 0;
    fc.assert(
      fc.property(schedules(), (s) => {
        for (const v of s.visits) {
          for (const c of rankCandidates(s, v.id)) {
            seen++;
            expect(c.flags.includes('over_40h')).toBe(
              checkAssignment(s, v.start, v.id, c.caregiverId).warnings.includes('over_40h'),
            );
          }
        }
      }),
      { numRuns: 50 },
    );
    expect(seen).toBeGreaterThan(0);
  }, 30_000);
});
