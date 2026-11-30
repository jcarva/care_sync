import { STEP_FLAGS } from './codes';
import type { StepFlag } from './codes';
import { OVERTIME_LIMIT_MIN } from './constants';
import { withVisitPlaced } from './lookup';
import type { ScheduleIndex } from './lookup';
import type { Caregiver, Visit } from './types';
import { minutesInWeek } from './workload';

/**
 * The flags of giving `visit` to `caregiver` in the state `index` describes: `over_40h`
 * when, in any week the visit touches, the caregiver's weekly minutes with the visit
 * placed in their day sequence exceed the limit. A visit that crosses a week boundary
 * counts only its part inside each week. The caregiver's own copy of the visit is not
 * counted twice. Flags never affect eligibility or score. Internal.
 */
export function flagsFor(index: ScheduleIndex, visit: Visit, caregiver: Caregiver): StepFlag[] {
  const after = withVisitPlaced(index.lists.get(caregiver.id) ?? [], visit);
  let over = false;
  let bounds = index.weekBounds(visit.start);
  for (;;) {
    if (minutesInWeek(after, bounds, index.locate, index.dayOf) > OVERTIME_LIMIT_MIN) over = true;
    if (bounds.end >= visit.end) break;
    bounds = index.weekBounds(bounds.end);
  }
  const flagged: Record<StepFlag, boolean> = { over_40h: over };
  return STEP_FLAGS.filter((flag) => flagged[flag]);
}
