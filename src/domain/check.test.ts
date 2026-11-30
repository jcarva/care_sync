import fc from 'fast-check';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { assignmentList } from './assignments';
import { brokenBuffers } from './buffers';
import { checkAssignment, checkEligibility, rankCandidates } from './candidates';
import { MAX_INSTANT, MIN_INSTANT } from './constants';
import { ASSIGNMENT_BLOCKS, ASSIGNMENT_WARNINGS } from './codes';
import type { AssignmentBlock, AssignmentWarning } from './codes';
import { clientLocator } from './lookup';
import {
  heavyWeek,
  nearMontreal,
  openToAll,
  reordered,
  supportedInstant,
  validSchedule,
} from './testing/arbitraries';
import {
  P0,
  P20,
  P21,
  SUNDAY,
  THURSDAY_WINDOW,
  X_START,
  at,
  backgroundVisits,
  baseCaregiver,
  baseClient,
  baseSchedule,
  targetVisit,
  visitAt,
} from './testing/fixtures';
import { travelMinutes } from './travel';
import type { AssignmentCheck, Client, Id, Instant, Schedule } from './types';
import { MINUTE_MS } from './units';

const check = (s: Schedule, now: Instant = X_START, visitId = 'x', caregiverId = 'k') =>
  checkAssignment(s, now, visitId, caregiverId);

const clientAt = (id: Id, location: Client['location']): Client => ({
  ...baseClient(),
  id,
  location,
});

describe('checkAssignment: the plain cases', () => {
  it('returns no block and no warning for a clean assignment', () => {
    expect(check(baseSchedule())).toEqual({ blocked: [], warnings: [] });
  });

  it('warns about 40 hours without blocking', () => {
    const s = baseSchedule({
      visits: [
        targetVisit({ end: X_START + 180 * MINUTE_MS }),
        ...backgroundVisits([570, 570, 570, 570], SUNDAY),
      ],
    });
    expect(check(s)).toEqual({ blocked: [], warnings: ['over_40h'] });
    expect(rankCandidates(s, 'x')).toMatchObject([{ caregiverId: 'k', flags: ['over_40h'] }]);
  });

  it('does not warn at exactly 40 hours', () => {
    const s = baseSchedule({
      visits: [
        targetVisit({ end: X_START + 180 * MINUTE_MS }),
        ...backgroundVisits([555, 555, 555, 555], SUNDAY),
      ],
    });
    expect(check(s)).toEqual({ blocked: [], warnings: [] });
  });

  it('throws for an unknown visit or caregiver', () => {
    expect(() => check(baseSchedule(), X_START, 'nope')).toThrow('Unknown visit nope');
    expect(() => check(baseSchedule(), X_START, 'x', 'nope')).toThrow('Unknown caregiver nope');
  });

  it('has the documented signature', () => {
    expectTypeOf(checkAssignment).parameters.toEqualTypeOf<[Schedule, Instant, Id, Id]>();
    expectTypeOf(checkAssignment).returns.toEqualTypeOf<AssignmentCheck>();
    expectTypeOf(rankCandidates).parameters.toEqualTypeOf<[Schedule, Id]>();
    expectTypeOf<ReturnType<typeof rankCandidates>[number]['flags']>().toEqualTypeOf<
      readonly 'over_40h'[]
    >();
  });
});

describe('checkAssignment: frozen and same caregiver', () => {
  it('blocks a visit that started a minute before now, not one that starts at now', () => {
    expect(check(baseSchedule(), X_START + MINUTE_MS).blocked).toEqual(['frozen']);
    expect(check(baseSchedule(), X_START).blocked).toEqual([]);
    expect(check(baseSchedule(), X_START - MINUTE_MS).blocked).toEqual([]);
  });

  it('blocks the current caregiver, whose own assignment is not an overlap', () => {
    const s = baseSchedule({ visits: [targetVisit({ assignedCaregiverId: 'k' })] });
    expect(check(s)).toEqual({ blocked: ['same_caregiver'], warnings: [] });
  });

  it('lists the blocks in the documented order', () => {
    const s = baseSchedule({
      caregivers: [baseCaregiver('k', { credential: 'psw' })],
      clients: [baseClient({ excludedCaregiverIds: ['k'] })],
      visits: [targetVisit({ assignedCaregiverId: 'k' })],
    });
    expect(check(s, X_START + MINUTE_MS).blocked).toEqual([
      'frozen',
      'same_caregiver',
      'credential',
      'exclusion',
    ]);
  });

  it('only lets now change the frozen block', () => {
    const s = baseSchedule({ visits: [targetVisit(), visitAt('a', 'X', at(56), at(57), 'k')] });
    const early = check(s, X_START - MINUTE_MS);
    const late = check(s, X_START + MINUTE_MS);
    expect(early.warnings).toEqual(late.warnings);
    expect(late.blocked).toEqual(['frozen', ...early.blocked]);
  });
});

describe('checkAssignment: the now argument', () => {
  it('throws a RangeError for a value that is not a supported instant', () => {
    for (const bad of [
      Number.NaN,
      undefined as unknown as number,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      MIN_INSTANT - 1,
      MAX_INSTANT + 1,
    ]) {
      expect(() => checkAssignment(baseSchedule(), bad, 'x', 'k')).toThrow(RangeError);
    }
  });

  it('accepts both bounds of the supported range', () => {
    expect(check(baseSchedule(), MIN_INSTANT).blocked).toEqual([]);
    expect(check(baseSchedule(), MAX_INSTANT).blocked).toEqual(['frozen']);
  });
});

describe('checkAssignment: travel warnings', () => {
  const withNeighbour = (visits: ReturnType<typeof visitAt>[], extra: Client[] = []) =>
    baseSchedule({ clients: [baseClient(), ...extra], visits: [targetVisit(), ...visits] });

  it('warns when the next visit starts too soon, and not when the gap fits', () => {
    const near = [clientAt('B', P0)];
    expect(travelMinutes(P0, baseClient().location)).toBe(12);
    const tight = withNeighbour([visitAt('b', 'B', at(59, 10), at(60), 'k')], near);
    expect(check(tight)).toEqual({ blocked: [], warnings: ['travel_after'] });
    const fits = withNeighbour([visitAt('b', 'B', at(59, 12), at(60), 'k')], near);
    expect(check(fits)).toEqual({ blocked: [], warnings: [] });
  });

  it('ranks a caregiver whose previous visit ends too close, and warns', () => {
    const s = withNeighbour([visitAt('a', 'A', at(57), at(57, 50), 'k')], [clientAt('A', P0)]);
    expect(rankCandidates(s, 'x').map((c) => c.caregiverId)).toEqual(['k']);
    expect(check(s)).toEqual({ blocked: [], warnings: ['travel_before'] });
  });

  it('counts the leg from home for the first visit of a window', () => {
    const window = (h: number, m: number) => ({ start: at(h, m), end: THURSDAY_WINDOW.end });
    const late = baseSchedule({
      caregivers: [baseCaregiver('k', { availability: [window(57, 50)] })],
    });
    expect(check(late)).toEqual({ blocked: [], warnings: ['travel_before'] });
    const fits = baseSchedule({
      caregivers: [baseCaregiver('k', { availability: [window(57, 48)] })],
    });
    expect(check(fits)).toEqual({ blocked: [], warnings: [] });
  });

  it('gives no home-leg warning to a visit outside every window', () => {
    const s = baseSchedule({
      caregivers: [baseCaregiver('k', { availability: [{ start: at(60), end: at(66) }] })],
    });
    expect(check(s)).toEqual({ blocked: ['outside_availability'], warnings: [] });
  });

  it('checks the leg across midnight', () => {
    const s = baseSchedule({
      caregivers: [baseCaregiver('k', { availability: [{ start: at(46), end: at(50) }] })],
      clients: [clientAt('A', P0), clientAt('X', P20)],
      visits: [
        targetVisit({ start: at(48, 5), end: at(49) }),
        visitAt('a', 'A', at(47), at(47, 50), 'k'),
      ],
    });
    expect(check(s, at(48))).toEqual({ blocked: [], warnings: ['travel_before'] });
  });

  it('ignores a broken pair that does not involve the visit', () => {
    const s = withNeighbour(
      [visitAt('p', 'A', at(63), at(63, 2), 'k'), visitAt('q', 'B', at(63, 5), at(63, 30), 'k')],
      [clientAt('A', P0), clientAt('B', P21)],
    );
    const list = assignmentList(s, 'k');
    expect(brokenBuffers(list, s.caregivers[0]!, clientLocator(s))).toEqual([
      { fromVisitId: 'p', toVisitId: 'q' },
    ]);
    expect(check(s)).toEqual({ blocked: [], warnings: [] });
  });

  it('does not report a break the assignment removes elsewhere', () => {
    // `q` starts 5 minutes into the window, 21 minutes from home: its home leg is broken
    // today. Placing `x` first in the window takes that leg away; only `x` is judged.
    const s = baseSchedule({
      caregivers: [baseCaregiver('k', { availability: [{ start: at(56), end: at(66) }] })],
      clients: [clientAt('X', P0), clientAt('B', P21)],
      visits: [
        targetVisit({ start: at(56), end: at(56, 1) }),
        visitAt('q', 'B', at(56, 5), at(57), 'k'),
      ],
    });
    const before = assignmentList(s, 'k');
    expect(brokenBuffers(before, s.caregivers[0]!, clientLocator(s))).toEqual([
      { fromVisitId: null, toVisitId: 'q' },
    ]);
    expect(check(s, at(56))).toEqual({ blocked: [], warnings: ['travel_after'] });
  });

  it('shows overlap as a block only', () => {
    const s = withNeighbour([visitAt('a', 'A', at(58, 30), at(59, 30), 'k')], [clientAt('A', P21)]);
    expect(check(s)).toEqual({ blocked: ['overlap'], warnings: [] });
  });

  it('lists the warnings in the documented order', () => {
    const s = baseSchedule({
      clients: [baseClient(), clientAt('A', P0)],
      visits: [
        targetVisit({ end: X_START + 180 * MINUTE_MS }),
        visitAt('a', 'A', at(57), at(57, 50), 'k'),
        visitAt('b', 'A', at(61, 10), at(62), 'k'),
        ...backgroundVisits([570, 570, 570, 570], SUNDAY),
      ],
    });
    expect(check(s).warnings).toEqual(['travel_before', 'travel_after', 'over_40h']);
  });
});

describe('checkAssignment: warnings are computed even when the assignment is blocked', () => {
  const heavy = (extra: ReturnType<typeof visitAt>[] = [], length = 570) =>
    baseSchedule({
      clients: [baseClient(), clientAt('A', P21)],
      visits: [
        targetVisit({ end: X_START + 180 * MINUTE_MS }),
        ...backgroundVisits([length, length, length, length], SUNDAY),
        ...extra,
      ],
    });

  it('reports over 40 hours next to the frozen block', () => {
    expect(check(heavy(), X_START + MINUTE_MS)).toEqual({
      blocked: ['frozen'],
      warnings: ['over_40h'],
    });
  });

  it('reports a tight neighbour next to the frozen block', () => {
    const s = baseSchedule({
      clients: [baseClient(), clientAt('B', P0)],
      visits: [targetVisit(), visitAt('b', 'B', at(59, 10), at(60), 'k')],
    });
    expect(check(s, X_START + MINUTE_MS)).toEqual({
      blocked: ['frozen'],
      warnings: ['travel_after'],
    });
  });

  it('counts overlapping visits in full, so an overlap block can carry over 40 hours', () => {
    // 'a' overlaps the target (Thursday 10:30-11:30 against 10:00-13:00).
    // Without it the week is exactly 40 hours; the overlapping hour pushes it over.
    const s = heavy([visitAt('a', 'A', at(58, 30), at(59, 30), 'k')], 555);
    expect(check(s)).toEqual({ blocked: ['overlap'], warnings: ['over_40h'] });
  });

  it('describes the current placement for the current caregiver', () => {
    const s = heavy();
    const held = {
      ...s,
      visits: s.visits.map((v) => (v.id === 'x' ? { ...v, assignedCaregiverId: 'k' } : v)),
    };
    expect(check(held)).toEqual({ blocked: ['same_caregiver'], warnings: ['over_40h'] });
  });
});

describe('properties over generated schedules', () => {
  const schedules = (): fc.Arbitrary<Schedule> =>
    fc.oneof(
      validSchedule(),
      validSchedule().map((s) => openToAll(nearMontreal(s))),
      heavyWeek(),
    );

  it('combines the frozen rule, the current caregiver and the eligibility codes', () => {
    fc.assert(
      fc.property(schedules(), supportedInstant(), (s, any) => {
        for (const v of s.visits) {
          for (const c of s.caregivers) {
            const eligibility = checkEligibility(s, v.id, c.id);
            const { blocked, warnings } = checkAssignment(s, any, v.id, c.id);
            expect(blocked.includes('frozen')).toBe(v.start < any);
            expect(blocked.includes('same_caregiver')).toBe(c.id === v.assignedCaregiverId);
            expect(blocked.filter((b) => b !== 'frozen' && b !== 'same_caregiver')).toEqual(
              eligibility,
            );
            const rank = (b: AssignmentBlock) => ASSIGNMENT_BLOCKS.indexOf(b);
            expect(blocked.map(rank)).toEqual([...blocked.map(rank)].sort((a, b) => a - b));
            expect(new Set(blocked).size).toBe(blocked.length);
            const wrank = (w: AssignmentWarning) => ASSIGNMENT_WARNINGS.indexOf(w);
            expect(warnings.map(wrank)).toEqual([...warnings.map(wrank)].sort((a, b) => a - b));
            expect(new Set(warnings).size).toBe(warnings.length);
          }
        }
      }),
      { numRuns: 50 },
    );
  }, 30_000);

  it('only changes the frozen block with now', () => {
    fc.assert(
      fc.property(schedules(), (s) => {
        for (const v of s.visits) {
          for (const c of s.caregivers) {
            const early = checkAssignment(s, v.start - MINUTE_MS, v.id, c.id);
            const late = checkAssignment(s, v.start + MINUTE_MS, v.id, c.id);
            expect(late.warnings).toEqual(early.warnings);
            expect(late.blocked.filter((b) => b !== 'frozen')).toEqual(early.blocked);
          }
        }
      }),
      { numRuns: 50 },
    );
  }, 30_000);

  it('agrees with a brute-force check of the two travel buffers', () => {
    let before = 0;
    let after = 0;
    fc.assert(
      fc.property(schedules(), (s) => {
        const locate = clientLocator(s);
        for (const v of s.visits) {
          for (const c of s.caregivers) {
            const placed: Schedule = {
              ...s,
              visits: s.visits.map((x) =>
                x.id === v.id ? { ...x, assignedCaregiverId: c.id } : x,
              ),
            };
            const list = assignmentList(placed, c.id);
            const i = list.findIndex((x) => x.id === v.id);
            const prev = list[i - 1];
            const next = list[i + 1];
            const window = c.availability.find((w) => w.start <= v.start && v.end <= w.end);
            const firstInWindow =
              window !== undefined &&
              list.find((x) => window.start <= x.start && x.end <= window.end)?.id === v.id;
            const expectBefore =
              (prev !== undefined &&
                prev.end <= v.start &&
                v.start - prev.end <
                  travelMinutes(locate(prev.clientId), locate(v.clientId)) * MINUTE_MS) ||
              (firstInWindow &&
                v.start - window.start <
                  travelMinutes(c.homeLocation, locate(v.clientId)) * MINUTE_MS);
            const expectAfter =
              next !== undefined &&
              v.end <= next.start &&
              next.start - v.end <
                travelMinutes(locate(v.clientId), locate(next.clientId)) * MINUTE_MS;
            const { warnings } = checkAssignment(s, v.start, v.id, c.id);
            expect(warnings.includes('travel_before')).toBe(expectBefore);
            expect(warnings.includes('travel_after')).toBe(expectAfter);
            if (expectBefore) before++;
            if (expectAfter) after++;
          }
        }
      }),
      { numRuns: 50 },
    );
    expect(before).toBeGreaterThan(0);
    expect(after).toBeGreaterThan(0);
  }, 30_000);

  it('does not depend on the order of the input lists', () => {
    fc.assert(
      fc.property(
        schedules().chain((s) => fc.tuple(fc.constant(s), reordered(s))),
        ([s, other]) => {
          for (const v of s.visits) {
            for (const c of s.caregivers) {
              expect(checkAssignment(other, v.start, v.id, c.id)).toEqual(
                checkAssignment(s, v.start, v.id, c.id),
              );
            }
          }
        },
      ),
      { numRuns: 50 },
    );
  }, 30_000);
});
