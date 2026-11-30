import { travelMinutes } from './travel';
import type { GeoPoint, Id, Instant, Interval, LocalDate, Visit } from './types';
import { MINUTE_MS } from './units';

/**
 * Minutes worked inside the week `bounds` by the visits of `list` (start, then id): the
 * part of each visit inside the week, plus the travel between consecutive visits that
 * start on the same local day, for visits starting in the week. Legs from and to home
 * never count. Internal.
 */
export function minutesInWeek(
  list: readonly Visit[],
  bounds: Interval,
  locate: (clientId: Id) => GeoPoint,
  dayOf: (instant: Instant) => LocalDate,
): number {
  let ms = 0;
  for (const v of list) {
    ms += Math.max(0, Math.min(v.end, bounds.end) - Math.max(v.start, bounds.start));
  }
  let minutes = ms / MINUTE_MS;
  for (const [i, a] of list.entries()) {
    const b = list[i + 1];
    if (b === undefined || a.start < bounds.start || a.start >= bounds.end) continue;
    if (dayOf(a.start) === dayOf(b.start)) {
      minutes += travelMinutes(locate(a.clientId), locate(b.clientId));
    }
  }
  return minutes;
}
