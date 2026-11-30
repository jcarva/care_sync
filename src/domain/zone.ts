/**
 * The one place that knows about the America/Toronto calendar. Internal: not
 * re-exported from the domain entry.
 *
 * Rules that keep results independent of the host time zone:
 * - the formatter is always called with an instant (a call without one reads the clock);
 * - only `Date.UTC` and UTC getters are used, never a local `Date` getter.
 *
 * Preconditions: instants are whole minutes inside the supported range, where
 * Toronto offsets are whole minutes and offset changes are months apart.
 */
import { TIME_ZONE } from './constants';
import type { Instant, LocalDate } from './types';
import { MINUTE_MS } from './units';

const DAY_MS = 24 * 60 * MINUTE_MS;

const formatter = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  calendar: 'gregory',
  numberingSystem: 'latn',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

const pad = (value: number, width: number): string => String(value).padStart(width, '0');

function dayToMs(date: LocalDate): number {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  return Date.UTC(year, month - 1, day);
}

function msToDay(ms: number): LocalDate {
  const d = new Date(ms);
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1, 2)}-${pad(d.getUTCDate(), 2)}`;
}

/** The local wall clock at an instant, read as if it were UTC. */
function wallAt(instant: Instant): number {
  const fields: Record<string, number> = {};
  for (const part of formatter.formatToParts(instant)) {
    if (part.type !== 'literal') fields[part.type] = Number(part.value);
  }
  return Date.UTC(
    fields['year']!,
    fields['month']! - 1,
    fields['day']!,
    fields['hour']!,
    fields['minute']!,
  );
}

/** Toronto calendar date and minute of the day at an instant. */
export function localDateTime(instant: Instant): { date: LocalDate; minuteOfDay: number } {
  const wall = wallAt(instant);
  const dayStart = Math.floor(wall / DAY_MS) * DAY_MS;
  return { date: msToDay(dayStart), minuteOfDay: (wall - dayStart) / MINUTE_MS };
}

/**
 * The earliest instant whose Toronto wall time is `minuteOfDay` on `date`. When that
 * wall time does not exist (clock change forward), the first instant after the gap.
 */
export function firstInstantAt(date: LocalDate, minuteOfDay: number): Instant {
  const wall = dayToMs(date) + minuteOfDay * MINUTE_MS;
  const before = wallAt(wall - DAY_MS) - (wall - DAY_MS);
  const after = wallAt(wall + DAY_MS) - (wall + DAY_MS);
  const matches = [wall - before, wall - after].filter((candidate) => wallAt(candidate) === wall);
  if (matches.length > 0) return Math.min(...matches);

  // In a gap: `low` shows a wall time before `wall`, `high` one after it.
  let low = wall - after;
  let high = wall - before;
  while (high - low > MINUTE_MS) {
    const mid = low + Math.floor((high - low) / 2 / MINUTE_MS) * MINUTE_MS;
    if (wallAt(mid) < wall) low = mid;
    else high = mid;
  }
  return high;
}

export function addDays(date: LocalDate, days: number): LocalDate {
  return msToDay(dayToMs(date) + days * DAY_MS);
}

/** Day of the week of a calendar date; 0 is Sunday. */
export function weekdayOf(date: LocalDate): number {
  return new Date(dayToMs(date)).getUTCDay();
}
