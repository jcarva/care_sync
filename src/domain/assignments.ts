import { compareIds } from './ids';
import { localDay } from './time';
import { travelMinutes } from './travel';
import type { Caregiver, DaySequence, Id, PreviousLeg, Schedule, Visit } from './types';

const byStartThenId = (a: Visit, b: Visit): number => a.start - b.start || compareIds(a.id, b.id);

/** The visits assigned to a caregiver, ordered by start and then id. Unknown caregiver: empty. */
export function assignmentList(schedule: Schedule, caregiverId: Id): Visit[] {
  return schedule.visits.filter((v) => v.assignedCaregiverId === caregiverId).sort(byStartThenId);
}

/** The assignment list grouped by the local day each visit starts on, days ascending. */
export function daySequences(schedule: Schedule, caregiverId: Id): DaySequence[] {
  const groups: { day: string; visits: Visit[] }[] = [];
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
  const list = [...assignmentList(schedule, caregiver.id).filter((v) => v.id !== visit.id), visit];
  list.sort(byStartThenId);
  const previous = list[list.indexOf(visit) - 1];
  const window = caregiver.availability.find((w) => w.start <= visit.start && visit.end <= w.end);

  const target = schedule.clients.find((c) => c.id === visit.clientId);
  if (target === undefined) throw new Error(`Unknown client ${visit.clientId}`);

  if (previous !== undefined && window !== undefined) {
    if (window.start <= previous.start && previous.end <= window.end) {
      const origin = schedule.clients.find((c) => c.id === previous.clientId);
      if (origin === undefined) throw new Error(`Unknown client ${previous.clientId}`);
      return {
        previousVisitId: previous.id,
        from: origin.location,
        minutes: travelMinutes(origin.location, target.location),
      };
    }
  }
  return {
    previousVisitId: null,
    from: caregiver.homeLocation,
    minutes: travelMinutes(caregiver.homeLocation, target.location),
  };
}
