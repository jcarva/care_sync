import { legInto } from './legs';
import { byStartThenId, indexSchedule } from './lookup';
import { localDay } from './time';
import type { Caregiver, DaySequence, Id, LocalDate, PreviousLeg, Schedule, Visit } from './types';

/** The visits assigned to a caregiver, ordered by start and then id. Unknown caregiver: empty. */
export function assignmentList(schedule: Schedule, caregiverId: Id): Visit[] {
  return schedule.visits.filter((v) => v.assignedCaregiverId === caregiverId).sort(byStartThenId);
}

/** The assignment list grouped by the local day each visit starts on, days ascending. */
export function daySequences(schedule: Schedule, caregiverId: Id): DaySequence[] {
  const groups: { day: LocalDate; visits: Visit[] }[] = [];
  for (const visit of assignmentList(schedule, caregiverId)) {
    const day = localDay(visit.start);
    const last = groups[groups.length - 1];
    if (last?.day === day) last.visits.push(visit);
    else groups.push({ day, visits: [visit] });
  }
  return groups;
}

/**
 * Where the caregiver comes from before `visit`, with `visit` placed in their assignment
 * list (it may be assigned already or be a candidate). The leg starts at the preceding
 * visit's client when that visit lies in the same availability window as `visit`;
 * otherwise it starts at home. The schedule must be valid.
 */
export function previousLeg(schedule: Schedule, visit: Visit, caregiver: Caregiver): PreviousLeg {
  const index = indexSchedule(schedule);
  return legInto(index.lists.get(caregiver.id) ?? [], visit, caregiver, index.locate);
}
