import { brokenBuffers } from './buffers';
import { ASSIGNMENT_BLOCKS, ASSIGNMENT_WARNINGS } from './codes';
import type { AssignmentBlock, AssignmentWarning, EligibilityCode } from './codes';
import { MAX_INSTANT, MIN_INSTANT } from './constants';
import { failingFilters, filterResults } from './filters';
import { flagsFor } from './guardrail';
import { compareIds } from './ids';
import { indexSchedule, withVisitPlaced } from './lookup';
import type { ScheduleIndex } from './lookup';
import { score } from './scoring';
import type { AssignmentCheck, Candidate, Caregiver, Id, Instant, Schedule, Visit } from './types';

/** Indexes the schedule and looks the visit and caregiver up; unknown ids throw. */
function lookUp(
  schedule: Schedule,
  visitId: Id,
  caregiverId: Id,
): { index: ScheduleIndex; visit: Visit; caregiver: Caregiver } {
  const index = indexSchedule(schedule);
  const visit = index.visits.get(visitId);
  if (visit === undefined) throw new Error(`Unknown visit ${visitId}`);
  const caregiver = index.caregivers.get(caregiverId);
  if (caregiver === undefined) throw new Error(`Unknown caregiver ${caregiverId}`);
  return { index, visit, caregiver };
}

/**
 * The hard filters a caregiver fails for a visit, in the order `credential`,
 * `outside_availability`, `absence`, `language`, `exclusion`, `overlap`; empty when the
 * caregiver is eligible. Every filter is evaluated. Travel buffers are not a filter, and
 * the visit's own assignment is not another visit for `overlap`.
 *
 * Precondition: a valid schedule and known ids; an unknown visit or caregiver throws.
 */
export function checkEligibility(
  schedule: Schedule,
  visitId: Id,
  caregiverId: Id,
): EligibilityCode[] {
  const { index, visit, caregiver } = lookUp(schedule, visitId, caregiverId);
  return failingFilters(index, visit, caregiver);
}

/**
 * The eligible caregivers for a visit, never the one it is assigned to, best first: total
 * score descending, then caregiver id ascending. Each carries its score breakdown, one
 * entry per factor in registry order. Each carries its guardrail flags (`over_40h`); a flag
 * never changes who is listed, the order or the total.
 *
 * Precondition: a valid schedule and a known visit id; an unknown visit throws.
 */
export function rankCandidates(schedule: Schedule, visitId: Id): Candidate[] {
  const index = indexSchedule(schedule);
  const visit = index.visits.get(visitId);
  if (visit === undefined) throw new Error(`Unknown visit ${visitId}`);

  const candidates: Candidate[] = [];
  for (const caregiver of schedule.caregivers) {
    if (caregiver.id === visit.assignedCaregiverId) continue;
    if (failingFilters(index, visit, caregiver).length > 0) continue;
    candidates.push({
      caregiverId: caregiver.id,
      ...score(index, visit, caregiver),
      flags: flagsFor(index, visit, caregiver),
    });
  }
  return candidates.sort((a, b) => b.total - a.total || compareIds(a.caregiverId, b.caregiverId));
}

/** Whether the buffer into and the buffer out of `visit` fit, once it is placed. */
function travelWarnings(
  index: ScheduleIndex,
  visit: Visit,
  caregiver: Caregiver,
): Record<'travel_before' | 'travel_after', boolean> {
  const list = withVisitPlaced(index.lists.get(caregiver.id) ?? [], visit);
  const breaks = brokenBuffers(list, caregiver, index.locate);
  return {
    travel_before: breaks.some((b) => b.toVisitId === visit.id),
    travel_after: breaks.some((b) => b.fromVisitId === visit.id),
  };
}

/**
 * Checks giving a visit to a caregiver by hand.
 *
 * - `blocked`, in the order `frozen` (the visit started before `now`), `same_caregiver`,
 *   then the eligibility codes: when it is not empty the assignment must not happen.
 * - `warnings`, in the order `travel_before`, `travel_after`, `over_40h`: when it is not
 *   empty the assignment needs confirmation. A travel warning means the buffer into (the
 *   leg from home counts) or out of the visit does not fit; the leg back home is not
 *   checked. `over_40h` means a week the visit touches ends above 40 hours.
 *
 * Everything is evaluated: warnings are computed even when `blocked` is not empty, and for
 * the visit's current caregiver they describe the current placement. `now` is only
 * compared with the visit's start.
 *
 * Precondition: a valid schedule and known ids; an unknown visit or caregiver throws. `now`
 * must be a finite instant inside `[MIN_INSTANT, MAX_INSTANT]`; anything else throws a
 * `RangeError`, so an invalid clock never lets a started visit through.
 */
export function checkAssignment(
  schedule: Schedule,
  now: Instant,
  visitId: Id,
  caregiverId: Id,
): AssignmentCheck {
  if (!(Number.isFinite(now) && MIN_INSTANT <= now && now <= MAX_INSTANT)) {
    throw new RangeError('now must be an instant inside the supported range');
  }
  const { index, visit, caregiver } = lookUp(schedule, visitId, caregiverId);
  const blocks: Record<AssignmentBlock, boolean> = {
    frozen: visit.start < now,
    same_caregiver: visit.assignedCaregiverId === caregiver.id,
    ...filterResults(index, visit, caregiver),
  };
  const warnings: Record<AssignmentWarning, boolean> = {
    ...travelWarnings(index, visit, caregiver),
    over_40h: flagsFor(index, visit, caregiver).includes('over_40h'),
  };
  return {
    blocked: ASSIGNMENT_BLOCKS.filter((b) => blocks[b]),
    warnings: ASSIGNMENT_WARNINGS.filter((w) => warnings[w]),
  };
}
