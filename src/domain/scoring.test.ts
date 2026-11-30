import { describe, expect, it } from 'vitest';
import { indexSchedule } from './lookup';
import { score } from './scoring';
import {
  P0,
  P11,
  P12,
  P20,
  at,
  baseCaregiver,
  baseClient,
  baseSchedule,
  targetVisit,
  visitAt,
  X_START,
} from './testing/fixtures';
import { travelMinutes } from './travel';
import type { FactorScore, GeoPoint, Schedule, Visit } from './types';
import { MINUTE_MS } from './units';

const scoreOf = (s: Schedule, caregiverId = 'k', visitId = 'x') => {
  const index = indexSchedule(s);
  return score(index, index.visits.get(visitId)!, index.caregivers.get(caregiverId)!);
};

const factor = (s: Schedule, name: FactorScore['factor'], caregiverId = 'k'): FactorScore =>
  scoreOf(s, caregiverId).breakdown.find((f) => f.factor === name)!;

/** One 10 hour visit per listed offset (hours from Tuesday midnight), assigned to `k`. */
const tenHourVisits = (startsInHours: number[], minutes = 600): Visit[] =>
  startsInHours.map((h, i) => visitAt(`bg${i}`, 'X', at(h), at(h) + minutes * MINUTE_MS, 'k'));

describe('preferences', () => {
  it('give 1 for every candidate when the client lists none', () => {
    const s = baseSchedule({
      caregivers: [
        baseCaregiver('k', { attributes: [] }),
        baseCaregiver('j', { attributes: ['pet_friendly', 'non_smoker'] }),
      ],
    });
    for (const id of ['k', 'j']) {
      expect(factor(s, 'preferences', id)).toEqual({
        factor: 'preferences',
        value: { num: 1, den: 1 },
        weight: 15,
        points: 15,
      });
    }
  });

  it('count matched tags over the listed tags', () => {
    const s = baseSchedule({
      caregivers: [baseCaregiver('k', { attributes: ['pet_friendly'] })],
      clients: [baseClient({ preferences: ['pet_friendly', 'non_smoker'] })],
    });
    expect(factor(s, 'preferences')).toMatchObject({ value: { num: 1, den: 2 }, points: 8 });
  });

  it('count a tag listed twice twice', () => {
    const s = baseSchedule({
      caregivers: [baseCaregiver('k', { attributes: ['pet_friendly'] })],
      clients: [baseClient({ preferences: ['pet_friendly', 'pet_friendly', 'non_smoker'] })],
    });
    expect(factor(s, 'preferences').value).toEqual({ num: 2, den: 3 });
  });
});

describe('continuity', () => {
  it('is 1 when the caregiver worked with the client before and 0 otherwise', () => {
    const s = baseSchedule({ clients: [baseClient({ pastCaregiverIds: ['k'] })] });
    expect(factor(s, 'continuity')).toMatchObject({ value: { num: 1, den: 1 }, points: 35 });
    expect(factor(baseSchedule(), 'continuity')).toMatchObject({
      value: { num: 0, den: 1 },
      points: 0,
    });
  });
});

describe('travel', () => {
  const homeAt = (offset: number): GeoPoint => ({ lat: P0.lat + offset, lon: P0.lon });
  const withHome = (home: GeoPoint): Schedule =>
    baseSchedule({
      caregivers: [baseCaregiver('k', { homeLocation: home })],
      clients: [baseClient({ location: P0 })],
    });

  it('is 0 at 60 minutes and beyond, and 1/60 at 59 minutes', () => {
    const at59 = homeAt(0.2185);
    const at60 = homeAt(0.2225);
    const at61 = homeAt(0.2265);
    expect([at59, at60, at61].map((h) => travelMinutes(h, P0))).toEqual([59, 60, 61]);
    expect(factor(withHome(at61), 'travel')).toMatchObject({
      value: { num: 0, den: 1 },
      points: 0,
    });
    expect(factor(withHome(at60), 'travel')).toMatchObject({
      value: { num: 0, den: 1 },
      points: 0,
    });
    expect(factor(withHome(at59), 'travel')).toMatchObject({
      value: { num: 1, den: 60 },
      points: 1,
    });
  });

  it('rounds 49/60 of 30 up to 25', () => {
    expect(travelMinutes(P11, P0)).toBe(11);
    expect(factor(withHome(P11), 'travel')).toMatchObject({
      value: { num: 49, den: 60 },
      points: 25,
    });
  });

  it('is 1 when the client is at home', () => {
    expect(factor(withHome(P0), 'travel')).toMatchObject({ value: { num: 1, den: 1 }, points: 30 });
  });

  describe('leg placement', () => {
    // Home is 8 minutes from the client; the previous client at P0 is 12 minutes away.
    const schedule = (previous: Visit, window = [{ start: at(56), end: at(66) }]): Schedule =>
      baseSchedule({
        caregivers: [baseCaregiver('k', { homeLocation: P20, availability: window })],
        clients: [baseClient(), { ...baseClient(), id: 'Q', location: P0 }],
        visits: [targetVisit(), previous],
      });
    const fromClient = { value: { num: 4, den: 5 }, points: 24 };
    const fromHome = { value: { num: 13, den: 15 }, points: 26 };

    it('starts from the previous visit when it lies in the same window', () => {
      expect(travelMinutes(P20, P12)).toBe(8);
      expect(factor(schedule(visitAt('p', 'Q', at(56), at(57), 'k')), 'travel')).toMatchObject(
        fromClient,
      );
    });

    it('starts from home when the previous visit lies in an earlier window', () => {
      const s = schedule(visitAt('p', 'Q', at(1), at(2), 'k'), [
        { start: at(0), end: at(10) },
        { start: at(56), end: at(66) },
      ]);
      expect(factor(s, 'travel')).toMatchObject(fromHome);
    });

    it('ignores a later visit in the list', () => {
      expect(factor(schedule(visitAt('p', 'Q', at(60), at(61), 'k')), 'travel')).toMatchObject(
        fromHome,
      );
    });

    it('starts from home for a visit outside every window', () => {
      const s = schedule(visitAt('p', 'Q', at(56), at(57), 'k'), []);
      expect(factor(s, 'travel')).toMatchObject(fromHome);
    });
  });
});

describe('workload', () => {
  const withBackground = (visits: Visit[]): Schedule =>
    baseSchedule({ visits: [targetVisit(), ...visits] });
  // Sunday, Monday, Tuesday and Wednesday starts, 08:00 each (Sunday is 48 hours before Tuesday).
  const days = [-40, -16, 8, 32];

  it('is 0 above 2400 minutes and at 2400, and 1/2400 (no points) at 2399', () => {
    const exact = tenHourVisits(days);
    expect(factor(withBackground(exact), 'workload')).toMatchObject({
      value: { num: 0, den: 1 },
      points: 0,
    });
    const over = [...exact, visitAt('extra', 'X', at(80), at(80, 1), 'k')];
    expect(factor(withBackground(over), 'workload')).toMatchObject({
      value: { num: 0, den: 1 },
      points: 0,
    });
    const under = [
      ...tenHourVisits(days.slice(0, 3)),
      ...tenHourVisits([32], 599).map((v) => ({ ...v, id: 'w' })),
    ];
    expect(factor(withBackground(under), 'workload')).toMatchObject({
      value: { num: 1, den: 2400 },
      points: 0,
    });
  });

  it('is 1 with no visits and 1/4 at 1800 minutes', () => {
    expect(factor(baseSchedule(), 'workload')).toMatchObject({
      value: { num: 1, den: 1 },
      points: 20,
    });
    expect(factor(withBackground(tenHourVisits(days.slice(0, 3))), 'workload')).toMatchObject({
      value: { num: 1, den: 4 },
      points: 5,
    });
  });

  it('rounds 300 spare minutes of 2400 (2.5 points) up to 3', () => {
    const visits = tenHourVisits(days.slice(0, 3)).concat(
      tenHourVisits([32], 300).map((v) => ({ ...v, id: 'w' })),
    );
    expect(factor(withBackground(visits), 'workload')).toMatchObject({
      value: { num: 1, den: 8 },
      points: 3,
    });
  });

  it('ignores visits in the previous and the next week', () => {
    const outside = [
      visitAt('before', 'X', at(-72), at(-72) + 600 * MINUTE_MS, 'k'),
      visitAt('after', 'X', at(120), at(120) + 600 * MINUTE_MS, 'k'),
    ];
    expect(factor(withBackground(outside), 'workload').value).toEqual({ num: 1, den: 1 });
  });

  it('counts only the part of a visit that crosses into the week', () => {
    const crossing = [visitAt('night', 'X', at(-49), at(-47), 'k')]; // Saturday 23:00 to Sunday 01:00
    expect(factor(withBackground(crossing), 'workload').value).toEqual({ num: 39, den: 40 });
  });

  it('counts same-day travel between two earlier visits', () => {
    const s = baseSchedule({
      clients: [baseClient(), { ...baseClient(), id: 'Q', location: P0 }],
      visits: [
        targetVisit(),
        visitAt('m1', 'X', at(-16), at(-15), 'k'),
        visitAt('m2', 'Q', at(-14), at(-13), 'k'),
      ],
    });
    // 60 + 60 minutes at work and 12 minutes between the two clients.
    expect(factor(s, 'workload').value).toEqual({ num: 189, den: 200 });
  });

  it('counts 2100 minutes as 3 points', () => {
    const visits = tenHourVisits(days.slice(0, 3)).concat(
      tenHourVisits([32], 300).map((v) => ({ ...v, id: 'w' })),
    );
    expect(factor(withBackground(visits), 'workload').points).toBe(3);
  });
});

describe('score with the visit taken out of its current caregiver', () => {
  it('does not depend on the visit being in the candidate list', () => {
    const background = [
      visitAt('before', 'Q', at(56), at(57), 'k'),
      visitAt('after', 'X', at(60), at(61), 'k'),
    ];
    const clients = [baseClient(), { ...baseClient(), id: 'Q', location: P0 }];
    const assigned = baseSchedule({
      clients,
      visits: [targetVisit({ assignedCaregiverId: 'k' }), ...background],
    });
    const open = baseSchedule({ clients, visits: [targetVisit(), ...background] });
    // The leg from the earlier visit (12 minutes) and the 132 minutes of other work are exact.
    for (const s of [assigned, open]) {
      expect(factor(s, 'travel').value).toEqual({ num: 4, den: 5 });
      expect(factor(s, 'workload').value).toEqual({ num: 189, den: 200 });
    }
    expect(scoreOf(assigned)).toEqual(scoreOf(open));
    expect(X_START).toBe(at(58));
  });
});

describe('the worked example', () => {
  it('adds 35 + 24 + 8 + 5 for a total of 72', () => {
    const s = baseSchedule({
      caregivers: [baseCaregiver('k', { attributes: ['pet_friendly'] })],
      clients: [
        baseClient({ pastCaregiverIds: ['k'], preferences: ['pet_friendly', 'non_smoker'] }),
      ],
      visits: [targetVisit(), ...tenHourVisits([-40, -16, 8])],
    });
    expect(travelMinutes(P0, P12)).toBe(12);
    const result = scoreOf(s);
    expect(result.breakdown).toEqual([
      { factor: 'continuity', value: { num: 1, den: 1 }, weight: 35, points: 35 },
      { factor: 'travel', value: { num: 4, den: 5 }, weight: 30, points: 24 },
      { factor: 'preferences', value: { num: 1, den: 2 }, weight: 15, points: 8 },
      { factor: 'workload', value: { num: 1, den: 4 }, weight: 20, points: 5 },
    ]);
    expect(result.total).toBe(72);
  });
});

describe('a visit of an unknown client', () => {
  it('is a broken precondition and throws', () => {
    const s = baseSchedule({ visits: [targetVisit({ clientId: 'nobody' })] });
    expect(() => scoreOf(s)).toThrow('Unknown client nobody');
  });
});
