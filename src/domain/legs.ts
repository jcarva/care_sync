import { byStartThenId } from './lookup';
import { travelMinutes } from './travel';
import type { Caregiver, GeoPoint, Id, Interval, PreviousLeg, Visit } from './types';

const holds = (window: Interval, visit: Visit): boolean =>
  window.start <= visit.start && visit.end <= window.end;

/**
 * The leg into `visit` when it is placed in `list`, a caregiver's assignment list (start,
 * then id). Entries with the visit's id are skipped, so the visit counts as placed whether
 * or not the list holds it. The leg starts at the preceding visit's client when that visit
 * and `visit` lie in one availability window, otherwise at home. Internal.
 */
export function legInto(
  list: readonly Visit[],
  visit: Visit,
  caregiver: Caregiver,
  locate: (clientId: Id) => GeoPoint,
): PreviousLeg {
  let previous: Visit | undefined;
  for (const entry of list) {
    if (entry.id === visit.id) continue;
    if (byStartThenId(entry, visit) >= 0) break;
    previous = entry;
  }
  const target = locate(visit.clientId);
  const window = caregiver.availability.find((w) => holds(w, visit));
  if (previous !== undefined && window !== undefined && holds(window, previous)) {
    const origin = locate(previous.clientId);
    return {
      previousVisitId: previous.id,
      from: origin,
      minutes: travelMinutes(origin, target),
    };
  }
  return {
    previousVisitId: null,
    from: caregiver.homeLocation,
    minutes: travelMinutes(caregiver.homeLocation, target),
  };
}
