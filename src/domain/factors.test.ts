import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { rankCandidates } from './candidates';
import { PREFERENCE_TAGS } from './codes';
import type { PreferenceTag } from './codes';
import {
  P12,
  at,
  baseCaregiver,
  baseClient,
  baseSchedule,
  targetVisit,
  visitAt,
} from './testing/fixtures';
import { travelMinutes } from './travel';
import type { Candidate, GeoPoint, Id, Ratio, Schedule, Visit } from './types';
import { MINUTE_MS } from './units';

/** What one caregiver brings to the visit; the two caregivers differ in one field at a time. */
interface Spec {
  readonly home: GeoPoint;
  readonly attributes: readonly PreferenceTag[];
  readonly past: boolean;
  /** The client point of an earlier visit in the same window, or `null` for none. */
  readonly predecessor: GeoPoint | null;
  /** Minutes of work on each of Sunday to Wednesday, Friday and Saturday (0 = no visit). */
  readonly work: readonly number[];
}

/** Start of the work visit on each of the six days around Thursday, in hours from Tuesday midnight. */
const WORK_DAY_HOURS = [-40, -16, 8, 32, 80, 104];

const meridian = (k: number): GeoPoint => ({ lat: 45.5 + k * 0.001, lon: -73.57 });
const pointOnMeridian = (): fc.Arbitrary<GeoPoint> =>
  fc.integer({ min: 0, max: 300 }).map(meridian);
const tags = (): fc.Arbitrary<PreferenceTag[]> => fc.subarray([...PREFERENCE_TAGS]);
const workDays = (): fc.Arbitrary<number[]> =>
  fc.array(fc.integer({ min: 0, max: 720 }), { minLength: 6, maxLength: 6 });

const shared = () =>
  fc.record({
    home: pointOnMeridian(),
    attributes: tags(),
    work: workDays(),
    preferences: tags(),
    continuity: fc.boolean(),
  });

type Shared = ReturnType<typeof shared> extends fc.Arbitrary<infer T> ? T : never;

const baseSpec = (s: Shared): Spec => ({
  home: s.home,
  attributes: s.attributes,
  past: s.continuity,
  predecessor: null,
  work: s.work,
});

/** A schedule with the open visit `x` and two caregivers `a` and `b` that pass every filter. */
function build(specs: { a: Spec; b: Spec }, preferences: readonly PreferenceTag[]): Schedule {
  const caregivers = (['a', 'b'] as const).map((id) =>
    baseCaregiver(id, { homeLocation: specs[id].home, attributes: specs[id].attributes }),
  );
  const clients = [
    baseClient({
      preferences,
      pastCaregiverIds: (['a', 'b'] as const).filter((id) => specs[id].past),
    }),
  ];
  const visits: Visit[] = [targetVisit()];
  for (const id of ['a', 'b'] as const) {
    const spec = specs[id];
    spec.work.forEach((minutes, i) => {
      if (minutes === 0) return;
      const start = at(WORK_DAY_HOURS[i]!);
      visits.push(visitAt(`work-${id}-${i}`, 'X', start, start + minutes * MINUTE_MS, id));
    });
    if (spec.predecessor !== null) {
      clients.push({ ...baseClient(), id: `P-${id}`, location: spec.predecessor });
      visits.push(visitAt(`before-${id}`, `P-${id}`, at(56), at(57), id));
    }
  }
  return baseSchedule({ caregivers, clients, visits });
}

/** The values the rules give, computed here without the module under test. */
const expected = (spec: Spec, preferences: readonly PreferenceTag[]) => {
  const minutes = travelMinutes(spec.predecessor ?? spec.home, P12);
  const work = spec.work.reduce((sum, m) => sum + m, 0) + (spec.predecessor === null ? 0 : 60);
  const matched = preferences.filter((tag) => spec.attributes.includes(tag)).length;
  return {
    minutes,
    cappedTravel: Math.min(60, minutes),
    work,
    cappedWork: Math.min(2400, work),
    matched,
  };
};

const sameValue = (value: Ratio, num: number, den: number): boolean =>
  value.num * den === num * value.den;

const find = (ranked: Candidate[], id: Id): Candidate => {
  const found = ranked.find((c) => c.caregiverId === id);
  if (found === undefined) throw new Error(`Candidate ${id} missing`);
  return found;
};

/** Ranks the visit and checks the values of both caregivers against the independent ones. */
function rankBoth(s: Schedule, specs: { a: Spec; b: Spec }, preferences: readonly PreferenceTag[]) {
  const ranked = rankCandidates(s, 'x');
  expect(ranked.map((c) => c.caregiverId).sort()).toEqual(['a', 'b']);
  for (const id of ['a', 'b'] as const) {
    const e = expected(specs[id], preferences);
    const by = Object.fromEntries(find(ranked, id).breakdown.map((f) => [f.factor, f.value]));
    expect(sameValue(by.continuity!, specs[id].past ? 1 : 0, 1)).toBe(true);
    expect(sameValue(by.travel!, 60 - e.cappedTravel, 60)).toBe(true);
    expect(
      sameValue(
        by.preferences!,
        preferences.length === 0 ? 1 : e.matched,
        preferences.length === 0 ? 1 : preferences.length,
      ),
    ).toBe(true);
    expect(sameValue(by.workload!, 2400 - e.cappedWork, 2400)).toBe(true);
  }
  return ranked;
}

/**
 * Checks that `better` never scores below `worse`, scores above when `strict`, and ties
 * when `equal`. Returns whether the run showed a strict difference.
 */
function expectOrder(ranked: Candidate[], better: Id, worse: Id, strict: boolean, equal: boolean) {
  const [b, w] = [find(ranked, better), find(ranked, worse)];
  expect(b.total).toBeGreaterThanOrEqual(w.total);
  if (strict) expect(b.total).toBeGreaterThan(w.total);
  if (equal) expect(b.total).toBe(w.total);
  return b.total > w.total;
}

const RUNS = 150;

describe('each factor moves the ranking the right way', () => {
  it('continuity: a past caregiver never ranks below one who is new to the client', () => {
    let strictRuns = 0;
    fc.assert(
      fc.property(shared(), fc.boolean(), (sh, aBetter) => {
        const specs = {
          a: { ...baseSpec(sh), past: aBetter },
          b: { ...baseSpec(sh), past: !aBetter },
        };
        const ranked = rankBoth(build(specs, sh.preferences), specs, sh.preferences);
        const [better, worse] = aBetter ? (['a', 'b'] as const) : (['b', 'a'] as const);
        if (expectOrder(ranked, better, worse, true, false)) strictRuns++;
      }),
      { numRuns: RUNS },
    );
    expect(strictRuns).toBeGreaterThan(0);
  }, 30_000);

  it.each(['home', 'predecessor'] as const)(
    'travel: a shorter leg (from the %s) never ranks lower',
    (source) => {
      let strictRuns = 0;
      let tied = 0;
      fc.assert(
        fc.property(shared(), pointOnMeridian(), pointOnMeridian(), (sh, pa, pb) => {
          const make = (point: GeoPoint): Spec =>
            source === 'home'
              ? { ...baseSpec(sh), home: point }
              : { ...baseSpec(sh), predecessor: point };
          const specs = { a: make(pa), b: make(pb) };
          const ranked = rankBoth(build(specs, sh.preferences), specs, sh.preferences);
          const [ea, eb] = [expected(specs.a, sh.preferences), expected(specs.b, sh.preferences)];
          const [better, worse, eBetter, eWorse] =
            ea.cappedTravel <= eb.cappedTravel
              ? (['a', 'b', ea, eb] as const)
              : (['b', 'a', eb, ea] as const);
          const gap = eWorse.cappedTravel - eBetter.cappedTravel;
          if (expectOrder(ranked, better, worse, gap >= 2, gap === 0)) strictRuns++;
          if (gap === 0) tied++;
        }),
        { numRuns: RUNS },
      );
      expect(strictRuns).toBeGreaterThan(0);
      expect(tied).toBeGreaterThan(0);
    },
    30_000,
  );

  it('preferences: more matched tags never rank lower', () => {
    let strictRuns = 0;
    fc.assert(
      fc.property(shared(), tags(), tags(), (sh, attributesA, attributesB) => {
        const specs = {
          a: { ...baseSpec(sh), attributes: attributesA },
          b: { ...baseSpec(sh), attributes: attributesB },
        };
        const ranked = rankBoth(build(specs, sh.preferences), specs, sh.preferences);
        const [ea, eb] = [expected(specs.a, sh.preferences), expected(specs.b, sh.preferences)];
        const [better, worse, eBetter, eWorse] =
          ea.matched >= eb.matched ? (['a', 'b', ea, eb] as const) : (['b', 'a', eb, ea] as const);
        const n = sh.preferences.length;
        const strict = n > 0 && 15 * (eBetter.matched - eWorse.matched) >= n;
        const equal = n === 0 || eBetter.matched === eWorse.matched;
        if (expectOrder(ranked, better, worse, strict, equal)) strictRuns++;
      }),
      { numRuns: RUNS },
    );
    expect(strictRuns).toBeGreaterThan(0);
  }, 30_000);

  it('workload: fewer weekly minutes never rank lower, and both caps tie', () => {
    let strictRuns = 0;
    let capped = 0;
    fc.assert(
      fc.property(shared(), workDays(), workDays(), (sh, workA, workB) => {
        const specs = {
          a: { ...baseSpec(sh), work: workA },
          b: { ...baseSpec(sh), work: workB },
        };
        const ranked = rankBoth(build(specs, sh.preferences), specs, sh.preferences);
        const [ea, eb] = [expected(specs.a, sh.preferences), expected(specs.b, sh.preferences)];
        const [better, worse, eBetter, eWorse] =
          ea.cappedWork <= eb.cappedWork
            ? (['a', 'b', ea, eb] as const)
            : (['b', 'a', eb, ea] as const);
        const gap = eWorse.cappedWork - eBetter.cappedWork;
        if (expectOrder(ranked, better, worse, gap >= 120, gap === 0)) strictRuns++;
        if (eBetter.work >= 2400) capped++;
      }),
      { numRuns: RUNS },
    );
    expect(strictRuns).toBeGreaterThan(0);
    expect(capped).toBeGreaterThan(0);
  }, 30_000);
});
