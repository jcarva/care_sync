import { FACTORS } from './codes';
import type { Factor } from './codes';
import { OVERTIME_LIMIT_MIN, TRAVEL_CAP_MIN, WEIGHTS } from './constants';
import { legInto } from './legs';
import type { ScheduleIndex } from './lookup';
import { ONE, ZERO, points, ratio } from './rational';
import type { Caregiver, FactorScore, Ratio, Visit } from './types';
import { minutesInWeek } from './workload';

/** A total score and the breakdown it adds up from. */
export interface Scored {
  readonly total: number;
  readonly breakdown: readonly FactorScore[];
}

/** `1 - x / cap` as an exact ratio, `0` at or beyond the cap. */
const remaining = (x: number, cap: number): Ratio => (x >= cap ? ZERO : ratio(cap - x, cap));

/**
 * The score of giving `visit` to `caregiver`, with the visit taken out of its current
 * caregiver's list first (the score only reads the candidate's own list, so this matters
 * only when the candidate already holds the visit). Does not check eligibility. A visit
 * outside every window of the caregiver is reached from home. Internal: not re-exported
 * from the entry.
 */
export function score(index: ScheduleIndex, visit: Visit, caregiver: Caregiver): Scored {
  const client = index.clients.get(visit.clientId);
  if (client === undefined) throw new Error(`Unknown client ${visit.clientId}`);
  const others = (index.lists.get(caregiver.id) ?? []).filter((w) => w.id !== visit.id);

  const preferences = client.preferences;
  const attributes = index.attributeSet(caregiver.id);
  const matched = preferences.filter((tag) => attributes.has(tag)).length;
  const values: Record<Factor, Ratio> = {
    continuity: index.clientSets(client.id).past.has(caregiver.id) ? ONE : ZERO,
    travel: remaining(legInto(others, visit, caregiver, index.locate).minutes, TRAVEL_CAP_MIN),
    preferences: preferences.length === 0 ? ONE : ratio(matched, preferences.length),
    workload: remaining(
      minutesInWeek(others, index.weekBounds(visit.start), index.locate, index.dayOf),
      OVERTIME_LIMIT_MIN,
    ),
  };
  const breakdown = FACTORS.map((factor): FactorScore => ({
    factor,
    value: values[factor],
    weight: WEIGHTS[factor],
    points: points(WEIGHTS[factor], values[factor]),
  }));
  return { total: breakdown.reduce((sum, f) => sum + f.points, 0), breakdown };
}
