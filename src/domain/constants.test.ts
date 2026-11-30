import { describe, expect, it } from 'vitest';
import { ACUITY_CODES, CREDENTIAL_CODES, FACTORS } from './codes';
import {
  ACUITY_RANK,
  CREDENTIAL_RANK,
  EARTH_RADIUS_M,
  MAX_INSTANT,
  MAX_MOVES_PER_TARGET,
  MIN_INSTANT,
  OVERTIME_LIMIT_MIN,
  PLANNER_MAX_EVALUATIONS,
  SPEED_KMH,
  TIME_ZONE,
  TRAVEL_CAP_MIN,
  WEEK_START,
  WEIGHTS,
} from './constants';

describe('constants', () => {
  it('pins the fixed values', () => {
    expect(TIME_ZONE).toBe('America/Toronto');
    expect(WEEK_START).toEqual({ weekday: 0, minuteOfDay: 0 });
    expect(MIN_INSTANT).toBe(Date.UTC(2000, 0, 1));
    expect(MIN_INSTANT).toBe(946_684_800_000);
    expect(MAX_INSTANT).toBe(Date.UTC(2100, 0, 1));
    expect(MAX_INSTANT).toBe(4_102_444_800_000);
    expect(OVERTIME_LIMIT_MIN).toBe(2400);
    expect(MAX_MOVES_PER_TARGET).toBe(2);
    expect(EARTH_RADIUS_M).toBe(6_371_000);
    expect(SPEED_KMH).toBe(25);
    expect(TRAVEL_CAP_MIN).toBe(60);
    expect(PLANNER_MAX_EVALUATIONS).toBe(50_000);
    expect(WEIGHTS).toEqual({ continuity: 35, travel: 30, preferences: 15, workload: 20 });
  });

  it('keeps every weight positive, one per factor in factor order, summing to 100', () => {
    expect(Object.keys(WEIGHTS)).toEqual([...FACTORS]);
    for (const weight of Object.values(WEIGHTS)) expect(weight).toBeGreaterThan(0);
    expect(Object.values(WEIGHTS).reduce((a, b) => a + b, 0)).toBe(100);
  });

  it('ranks credentials and acuity from highest to lowest and covers every member', () => {
    expect(Object.keys(CREDENTIAL_RANK)).toEqual([...CREDENTIAL_CODES]);
    expect(Object.keys(ACUITY_RANK)).toEqual([...ACUITY_CODES]);
    expect(CREDENTIAL_RANK.rn).toBeGreaterThan(CREDENTIAL_RANK.lpn);
    expect(CREDENTIAL_RANK.lpn).toBeGreaterThan(CREDENTIAL_RANK.psw);
    expect(ACUITY_RANK.high).toBeGreaterThan(ACUITY_RANK.medium);
    expect(ACUITY_RANK.medium).toBeGreaterThan(ACUITY_RANK.low);
  });
});
