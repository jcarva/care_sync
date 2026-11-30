import { MAX_INSTANT, MIN_INSTANT, WEEK_START } from './constants';
import type { Instant, Interval, LocalDate, WeekMinutes } from './types';
import { MINUTE_MS } from './units';
import { addDays, firstInstantAt, localDateTime, weekdayOf } from './zone';

/** The Toronto calendar day of an instant in the supported range. */
export function localDay(instant: Instant): LocalDate {
  return localDateTime(instant).date;
}

/** The first day (a Sunday) of the week that contains `day`. */
export function weekOf(day: LocalDate): LocalDate {
  return addDays(day, -((weekdayOf(day) - WEEK_START.weekday + 7) % 7));
}

/** The instants from the start of the week named by `week` to the start of the next one. */
export function weekInterval(week: LocalDate): Interval {
  return {
    start: firstInstantAt(week, WEEK_START.minuteOfDay),
    end: firstInstantAt(addDays(week, 7), WEEK_START.minuteOfDay),
  };
}

/** Length of an interval in whole minutes. */
export function intervalMinutes(interval: Interval): number {
  return (interval.end - interval.start) / MINUTE_MS;
}

/**
 * Splits an interval at local week starts; weeks with no minutes are left out.
 *
 * Precondition: `start <= end`, both inside `[MIN_INSTANT, MAX_INSTANT]`. An empty interval
 * gives `[]`. Anything else throws a `RangeError`, so the loop is bounded for every input.
 */
export function minutesPerWeek(interval: Interval): WeekMinutes[] {
  if (!(
    MIN_INSTANT <= interval.start &&
    interval.start <= interval.end &&
    interval.end <= MAX_INSTANT
  )) {
    throw new RangeError('Interval must satisfy start <= end inside the supported range');
  }
  const result: WeekMinutes[] = [];
  let week = weekOf(localDay(interval.start));
  for (;;) {
    const bounds = weekInterval(week);
    if (bounds.start >= interval.end) return result;
    const minutes = intervalMinutes({
      start: Math.max(interval.start, bounds.start),
      end: Math.min(interval.end, bounds.end),
    });
    if (minutes > 0) result.push({ week, minutes });
    week = addDays(week, 7);
  }
}
