import { indexSchedule } from './lookup';
import { weekInterval, weekOf } from './time';
import type { Id, LocalDate, Schedule } from './types';
import { minutesInWeek } from './workload';

/**
 * Minutes a caregiver works in a week: the part of each assigned visit inside the week,
 * plus the travel between consecutive visits of the same local day, for days in the week.
 * Legs from and to home never count. Overlapping visits both count in full.
 *
 * `week` may be any date of the week; `weekOf` names it. An unknown caregiver or a week
 * without visits gives 0. The schedule must be valid.
 */
export function weeklyMinutes(schedule: Schedule, caregiverId: Id, week: LocalDate): number {
  const index = indexSchedule(schedule);
  return minutesInWeek(
    index.lists.get(caregiverId) ?? [],
    weekInterval(weekOf(week)),
    index.locate,
    index.dayOf,
  );
}
