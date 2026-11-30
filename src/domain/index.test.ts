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

  it('keeps the test generators out of the public entry', () => {
    expect('validSchedule' in domain).toBe(false);
    expect(Object.keys(domain).some((name) => /arbitrar/i.test(name))).toBe(false);
  });
});
