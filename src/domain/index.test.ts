import { describe, expect, it } from 'vitest';
import * as domain from './index';
import { SCHEDULE_ERRORS, WEIGHTS, compareIds, validateSchedule } from './index';

describe('domain entry', () => {
  it('exposes the validator, the id comparator, the code registry and the constants', () => {
    expect(typeof validateSchedule).toBe('function');
    expect(typeof compareIds).toBe('function');
    expect(SCHEDULE_ERRORS).toHaveLength(9);
    expect(WEIGHTS.continuity).toBe(35);
  });

  it('exposes the time, travel and assignment functions but not the zone helper', () => {
    for (const name of [
      'localDay',
      'weekOf',
      'weekInterval',
      'intervalMinutes',
      'minutesPerWeek',
      'distanceMetres',
      'travelMinutes',
      'assignmentList',
      'daySequences',
      'previousLeg',
      'atRisk',
      'weeklyMinutes',
      'uncovered',
      'checkEligibility',
      'rankCandidates',
      'checkAssignment',
    ]) {
      expect(typeof (domain as Record<string, unknown>)[name]).toBe('function');
    }
    expect('firstInstantAt' in domain).toBe(false);
    expect('localDateTime' in domain).toBe(false);
    for (const name of [
      'brokenBuffers',
      'assignmentsByCaregiver',
      'clientLocator',
      'MINUTE_MS',
      'score',
      'indexSchedule',
      'failingFilters',
      'filterResults',
      'flagsFor',
      'withVisitPlaced',
      'legInto',
      'minutesInWeek',
      'points',
      'ratio',
    ]) {
      expect(name in domain).toBe(false);
    }
  });

  it('keeps the test generators out of the public entry', () => {
    expect('validSchedule' in domain).toBe(false);
    expect(Object.keys(domain).some((name) => /arbitrar/i.test(name))).toBe(false);
  });
});
