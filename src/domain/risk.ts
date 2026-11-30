import { RISK_REASONS } from './codes';
import type { RiskReason } from './codes';
import { brokenBuffers } from './buffers';
import { compareIds } from './ids';
import { assignmentsByCaregiver, clientLocator, comparePriority } from './lookup';
import type { Absence, AtRiskVisit, Id, Instant, Schedule } from './types';

/**
 * The assigned visits at risk, each with its reasons in the order `absence`, `overlap`,
 * `travel_buffer` (no repeats), sorted by visit id. Unassigned visits never appear.
 *
 * - `absence`: an absence of the visit's caregiver overlaps it.
 * - `overlap`: another visit of the same caregiver overlaps it.
 * - `travel_buffer`: the buffer into or out of it is broken; both visits of a pair get it.
 *
 * The schedule must be valid; a visit assigned to an unknown caregiver or client throws.
 */
export function atRisk(schedule: Schedule): AtRiskVisit[] {
  const lists = assignmentsByCaregiver(schedule);
  const locate = clientLocator(schedule);
  const caregivers = new Map(schedule.caregivers.map((c) => [c.id, c]));
  const absences = new Map<Id, Absence[]>();
  for (const absence of schedule.absences) {
    const group = absences.get(absence.caregiverId);
    if (group === undefined) absences.set(absence.caregiverId, [absence]);
    else group.push(absence);
  }

  const result: AtRiskVisit[] = [];
  for (const [caregiverId, list] of lists) {
    const caregiver = caregivers.get(caregiverId);
    if (caregiver === undefined) throw new Error(`Unknown caregiver ${caregiverId}`);
    const reasons = new Map<Id, Set<RiskReason>>();
    const mark = (id: Id, reason: RiskReason): void => {
      const set = reasons.get(id);
      if (set === undefined) reasons.set(id, new Set([reason]));
      else set.add(reason);
    };

    const own = absences.get(caregiverId) ?? [];
    for (const visit of list) {
      if (own.some((a) => a.start < visit.end && visit.start < a.end)) mark(visit.id, 'absence');
    }
    for (const [i, visit] of list.entries()) {
      for (let j = i + 1; j < list.length && list[j]!.start < visit.end; j++) {
        mark(visit.id, 'overlap');
        mark(list[j]!.id, 'overlap');
      }
    }
    for (const b of brokenBuffers(list, caregiver, locate)) {
      if (b.fromVisitId !== null) mark(b.fromVisitId, 'travel_buffer');
      mark(b.toVisitId, 'travel_buffer');
    }

    for (const [visitId, set] of reasons) {
      result.push({ visitId, reasons: RISK_REASONS.filter((r) => set.has(r)) });
    }
  }
  return result.sort((a, b) => compareIds(a.visitId, b.visitId));
}

/**
 * Ids of the visits that still need covering and start at or after `now`: assigned visits
 * at risk, plus unassigned visits not left open. Planner priority order: acuity rank
 * descending, then start, then id. The schedule must be valid.
 */
export function uncovered(schedule: Schedule, now: Instant): Id[] {
  const riskyIds = new Set(atRisk(schedule).map((entry) => entry.visitId));
  return schedule.visits
    .filter(
      (v) =>
        v.start >= now &&
        (v.assignedCaregiverId === null ? v.leftOpen === null : riskyIds.has(v.id)),
    )
    .sort(comparePriority)
    .map((v) => v.id);
}
