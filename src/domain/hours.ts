import { assignmentList } from './assignments';
import { clientLocator } from './lookup';
import { localDay, weekInterval, weekOf } from './time';
import { travelMinutes } from './travel';
import type { Id, LocalDate, Schedule } from './types';
import { MINUTE_MS } from './units';

/**
 * Minutes a caregiver works in a week: the part of each assigned visit inside the week,
 * plus the travel between consecutive visits of the same local day, for days in the week.
 * Legs from and to home never count. Overlapping visits both count in full.
 *
 * `week` may be any date of the week; `weekOf` names it. An unknown caregiver or a week
 * without visits gives 0. The schedule must be valid.
 */
export function weeklyMinutes(schedule: Schedule, caregiverId: Id, week: LocalDate): number {
  const bounds = weekInterval(weekOf(week));
  const list = assignmentList(schedule, caregiverId);
  const locate = clientLocator(schedule);

  let ms = 0;
  for (const v of list) {
    ms += Math.max(0, Math.min(v.end, bounds.end) - Math.max(v.start, bounds.start));
  }
  let minutes = ms / MINUTE_MS;
  for (const [i, a] of list.entries()) {
    const b = list[i + 1];
    if (b === undefined || a.start < bounds.start || a.start >= bounds.end) continue;
    if (localDay(a.start) === localDay(b.start)) {
      minutes += travelMinutes(locate(a.clientId), locate(b.clientId));
    }
  }
  return minutes;
}
