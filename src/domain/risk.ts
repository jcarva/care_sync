import { RISK_REASONS } from './codes';
import type { RiskReason } from './codes';
import { brokenBuffers } from './buffers';
import { compareIds } from './ids';
import { comparePriority, indexSchedule } from './lookup';
import type { Absence, AtRiskVisit, Id, Instant, Interval, Schedule } from './types';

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
  const index = indexSchedule(schedule);

  const result: AtRiskVisit[] = [];
  for (const [caregiverId, list] of index.lists) {
    const caregiver = index.caregivers.get(caregiverId);
    if (caregiver === undefined) throw new Error(`Unknown caregiver ${caregiverId}`);
    const reasons = new Map<Id, Set<RiskReason>>();
    const mark = (id: Id, reason: RiskReason): void => {
      const set = reasons.get(id);
      if (set === undefined) reasons.set(id, new Set([reason]));
      else set.add(reason);
    };

    // Absences, merged into separated intervals; visits come in start order, so one
    // pointer finds the first interval that ends after the visit starts.
    const merged = mergeAbsences(index.absences.get(caregiverId) ?? []);
    let pointer = 0;
    // Overlap: a visit overlaps an earlier one when it starts before the largest earlier
    // end, and a later one when the next visit starts before it ends.
    let maxEnd = -Infinity;
    for (const [i, visit] of list.entries()) {
      while (pointer < merged.length && merged[pointer]!.end <= visit.start) pointer++;
      const next = merged[pointer];
      if (next !== undefined && next.start < visit.end) mark(visit.id, 'absence');
      const following = list[i + 1];
      if (visit.start < maxEnd || (following !== undefined && following.start < visit.end)) {
        mark(visit.id, 'overlap');
      }
      maxEnd = Math.max(maxEnd, visit.end);
    }
    for (const b of brokenBuffers(list, caregiver, index.locate)) {
      if (b.fromVisitId !== null) mark(b.fromVisitId, 'travel_buffer');
      mark(b.toVisitId, 'travel_buffer');
    }

    for (const [visitId, set] of reasons) {
      result.push({ visitId, reasons: RISK_REASONS.filter((r) => set.has(r)) });
    }
  }
  return result.sort((a, b) => compareIds(a.visitId, b.visitId));
}

/** Absences sorted by start, merged where they overlap or touch. */
function mergeAbsences(sorted: readonly Absence[]): Interval[] {
  const merged: { start: Instant; end: Instant }[] = [];
  for (const a of sorted) {
    const last = merged[merged.length - 1];
    if (last !== undefined && a.start <= last.end) last.end = Math.max(last.end, a.end);
    else merged.push({ start: a.start, end: a.end });
  }
  return merged;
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
