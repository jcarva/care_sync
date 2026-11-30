import type { EligibilityCode } from './codes';
import { failingFilters } from './filters';
import { compareIds } from './ids';
import { indexSchedule } from './lookup';
import { score } from './scoring';
import type { Candidate, Id, Schedule } from './types';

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
  const index = indexSchedule(schedule);
  const visit = index.visits.get(visitId);
  if (visit === undefined) throw new Error(`Unknown visit ${visitId}`);
  const caregiver = index.caregivers.get(caregiverId);
  if (caregiver === undefined) throw new Error(`Unknown caregiver ${caregiverId}`);
  return failingFilters(index, visit, caregiver);
}

/**
 * The eligible caregivers for a visit, never the one it is assigned to, best first: total
 * score descending, then caregiver id ascending. Each carries its score breakdown, one
 * entry per factor in registry order. Guardrail flags are not part of the result yet.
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
    candidates.push({ caregiverId: caregiver.id, ...score(index, visit, caregiver) });
  }
  return candidates.sort((a, b) => b.total - a.total || compareIds(a.caregiverId, b.caregiverId));
}
