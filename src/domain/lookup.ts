import { ACUITY_RANK } from './constants';
import { compareIds } from './ids';
import type { Client, GeoPoint, Id, Schedule, Visit } from './types';

/** The one assignment order: start ascending, then id. */
export const byStartThenId = (a: Visit, b: Visit): number =>
  a.start - b.start || compareIds(a.id, b.id);

/** Planner priority: acuity rank descending, then start, then id. */
export const comparePriority = (a: Visit, b: Visit): number =>
  ACUITY_RANK[b.acuity] - ACUITY_RANK[a.acuity] || byStartThenId(a, b);

/** Assigned visits grouped by caregiver, each list in assignment order. One pass, no input mutated. */
export function assignmentsByCaregiver(schedule: Schedule): Map<Id, Visit[]> {
  const groups = new Map<Id, Visit[]>();
  for (const visit of schedule.visits) {
    if (visit.assignedCaregiverId === null) continue;
    const list = groups.get(visit.assignedCaregiverId);
    if (list === undefined) groups.set(visit.assignedCaregiverId, [visit]);
    else list.push(visit);
  }
  for (const list of groups.values()) list.sort(byStartThenId);
  return groups;
}

/** Looks a client location up by id; an unknown client is a broken precondition. */
export function clientLocator(schedule: Schedule): (clientId: Id) => GeoPoint {
  const clients = new Map<Id, Client>(schedule.clients.map((c) => [c.id, c]));
  return (clientId) => {
    const client = clients.get(clientId);
    if (client === undefined) throw new Error(`Unknown client ${clientId}`);
    return client.location;
  };
}
