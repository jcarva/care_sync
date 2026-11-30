import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import * as domain from './index';
import { validSchedule } from './testing/arbitraries';
import { MIN_INSTANT } from './constants';
import type { Schedule } from './types';
import { MINUTE_MS } from './units';

/**
 * Calls every public function of the domain entry with values taken from the schedule.
 * Returns the names it called, so the guard below can compare them with the entry.
 */
function callEveryFunction(s: Schedule, pick: number): string[] {
  const c = s.caregivers[pick % s.caregivers.length]!;
  const client = s.clients[pick % s.clients.length]!;
  const v = s.visits[pick % Math.max(1, s.visits.length)] ?? {
    start: MIN_INSTANT,
    end: MIN_INSTANT + MINUTE_MS,
  };
  const day = domain.localDay(v.start);
  const week = domain.weekOf(day);
  const called: string[] = [];
  const call = (name: string, run: () => unknown): void => {
    called.push(name);
    run();
  };

  call('assignmentList', () => domain.assignmentList(s, c.id));
  call('daySequences', () => domain.daySequences(s, c.id));
  call('previousLeg', () => {
    const assigned = s.visits.find((x) => x.assignedCaregiverId !== null);
    if (assigned !== undefined) {
      const owner = s.caregivers.find((x) => x.id === assigned.assignedCaregiverId)!;
      domain.previousLeg(s, assigned, owner);
    }
  });
  call('localDay', () => domain.localDay(v.start));
  call('weekOf', () => domain.weekOf(day));
  call('weekInterval', () => domain.weekInterval(week));
  call('intervalMinutes', () => domain.intervalMinutes(v));
  call('minutesPerWeek', () => domain.minutesPerWeek(v));
  call('distanceMetres', () => domain.distanceMetres(c.homeLocation, client.location));
  call('travelMinutes', () => domain.travelMinutes(c.homeLocation, client.location));
  call('validateSchedule', () => domain.validateSchedule(s));
  call('compareIds', () => domain.compareIds(c.id, client.id));
  call('isMember', () => domain.isMember(domain.RISK_REASONS, 'overlap'));
  call('assertNever', () => {
    try {
      domain.assertNever('x' as never);
    } catch {
      // The function always throws; only its lack of side effects matters here.
    }
  });
  call('atRisk', () => domain.atRisk(s));
  call('weeklyMinutes', () => domain.weeklyMinutes(s, c.id, day));
  call('uncovered', () => domain.uncovered(s, v.start));
  call('checkEligibility', () => {
    const visit = s.visits[pick % Math.max(1, s.visits.length)];
    if (visit !== undefined) domain.checkEligibility(s, visit.id, c.id);
  });
  call('checkAssignment', () => {
    const visit = s.visits[pick % Math.max(1, s.visits.length)];
    if (visit !== undefined) domain.checkAssignment(s, visit.start, visit.id, c.id);
  });
  call('rankCandidates', () => {
    const visit = s.visits[pick % Math.max(1, s.visits.length)];
    if (visit !== undefined) domain.rankCandidates(s, visit.id);
  });
  return called;
}

const freeze = <T>(value: T): T => {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) freeze(inner);
  }
  return value;
};

describe('purity of the public functions', () => {
  it('calls every function the entry exposes', () => {
    const exposed = Object.entries(domain)
      .filter(([, value]) => typeof value === 'function')
      .map(([name]) => name)
      .sort();
    const s = fc.sample(validSchedule(), 1)[0]!;
    expect(callEveryFunction(s, 0).sort()).toEqual(exposed);
  });

  it('leaves the schedule unchanged', () => {
    fc.assert(
      fc.property(validSchedule(), fc.nat(), (s, pick) => {
        const clone = structuredClone(s);
        callEveryFunction(s, pick);
        expect(s).toEqual(clone);
      }),
    );
  }, 30_000);

  it('does not write to a frozen schedule, whatever the prototype of its objects', () => {
    fc.assert(
      fc.property(validSchedule(), fc.nat(), (s, pick) => {
        // A write to any frozen object throws in strict mode (modules are strict).
        callEveryFunction(freeze(s), pick);
      }),
    );
  }, 30_000);
});
