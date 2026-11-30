import { travelMinutes } from './travel';
import type { Caregiver, GeoPoint, Id, Interval, Visit } from './types';
import { MINUTE_MS } from './units';

/** A travel buffer that does not fit. `fromVisitId` is `null` for the leg from home. */
export interface BufferBreak {
  readonly fromVisitId: Id | null;
  readonly toVisitId: Id;
}

/**
 * The broken travel buffers of one caregiver, in list order. `list` is the caregiver's
 * assignment list (start, then id). Internal: not re-exported from the domain entry.
 *
 * - Pairs: consecutive visits A, B with `A.end <= B.start` are broken when the gap is
 *   shorter than the travel time between their clients. An overlapping pair is skipped.
 * - Home legs: the first visit inside each availability window is broken when the time
 *   from the window start is shorter than the travel from home. A visit inside no window
 *   gets no check, and the leg back home is never checked.
 */
export function brokenBuffers(
  list: readonly Visit[],
  caregiver: Caregiver,
  locate: (clientId: Id) => GeoPoint,
): BufferBreak[] {
  const breaks: BufferBreak[] = [];
  const usedWindows = new Set<Interval>();
  // Windows are separated, so the only window that can hold a visit is the last one
  // starting at or before it; visits come in start order, so the pointer only moves forward.
  const windows = [...caregiver.availability].sort((a, b) => a.start - b.start);
  let pointer = -1;
  for (const [i, visit] of list.entries()) {
    const previous = list[i - 1];
    if (previous !== undefined && previous.end <= visit.start) {
      const travel = travelMinutes(locate(previous.clientId), locate(visit.clientId));
      if (visit.start - previous.end < travel * MINUTE_MS) {
        breaks.push({ fromVisitId: previous.id, toVisitId: visit.id });
      }
    }
    while (pointer + 1 < windows.length && windows[pointer + 1]!.start <= visit.start) pointer++;
    const candidate = windows[pointer];
    const window = candidate !== undefined && visit.end <= candidate.end ? candidate : undefined;
    if (window !== undefined && !usedWindows.has(window)) {
      usedWindows.add(window);
      const travel = travelMinutes(caregiver.homeLocation, locate(visit.clientId));
      if (visit.start - window.start < travel * MINUTE_MS) {
        breaks.push({ fromVisitId: null, toVisitId: visit.id });
      }
    }
  }
  return breaks;
}
