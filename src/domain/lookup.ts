import type { PreferenceTag } from './codes';
import { ACUITY_RANK } from './constants';
import { compareIds } from './ids';
import { localDay, weekInterval, weekOf } from './time';
import type {
  Absence,
  Caregiver,
  Client,
  GeoPoint,
  Id,
  Instant,
  Interval,
  LocalDate,
  Schedule,
  Visit,
} from './types';

/** The one assignment order: start ascending, then id. */
export const byStartThenId = (a: Visit, b: Visit): number =>
  a.start - b.start || compareIds(a.id, b.id);

/** Planner priority: acuity rank descending, then start, then id. */
export const comparePriority = (a: Visit, b: Visit): number =>
  ACUITY_RANK[b.acuity] - ACUITY_RANK[a.acuity] || byStartThenId(a, b);

/**
 * `list` without the entries of `visit.id`, with `visit` inserted at its assignment-order
 * position: the caregiver's list after the assignment. A new array; the input is untouched.
 */
export function withVisitPlaced(list: readonly Visit[], visit: Visit): Visit[] {
  const placed: Visit[] = [];
  let inserted = false;
  for (const entry of list) {
    if (entry.id === visit.id) continue;
    if (!inserted && byStartThenId(visit, entry) < 0) {
      placed.push(visit);
      inserted = true;
    }
    placed.push(entry);
  }
  if (!inserted) placed.push(visit);
  return placed;
}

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

/** A client's caregiver id lists as sets, for constant-time membership tests. */
export interface ClientSets {
  readonly excluded: ReadonlySet<Id>;
  readonly past: ReadonlySet<Id>;
}

/**
 * Read-only lookups over one schedule, built once per public call and dropped when the
 * call returns: no state lives between calls. Internal: not re-exported from the entry.
 */
export interface ScheduleIndex {
  readonly caregivers: ReadonlyMap<Id, Caregiver>;
  readonly clients: ReadonlyMap<Id, Client>;
  readonly visits: ReadonlyMap<Id, Visit>;
  /** Assignment lists per caregiver (start, then id). */
  readonly lists: ReadonlyMap<Id, readonly Visit[]>;
  /** Absences per caregiver (start, then id). */
  readonly absences: ReadonlyMap<Id, readonly Absence[]>;
  /** The excluded and past caregiver ids of a client as sets, memoised in this index. */
  clientSets(clientId: Id): ClientSets;
  /** The attributes of a caregiver as a set, memoised in this index. */
  attributeSet(caregiverId: Id): ReadonlySet<PreferenceTag>;
  /** A client location by id; an unknown client throws. */
  locate(clientId: Id): GeoPoint;
  /** The Toronto day of an instant, memoised in this index. */
  dayOf(instant: Instant): LocalDate;
  /** The week that contains the instant, memoised by local day. */
  weekBounds(instant: Instant): Interval;
}

const mapById = <T extends { readonly id: Id }>(items: readonly T[]): Map<Id, T> =>
  new Map(items.map((item) => [item.id, item]));

/** Builds the index: one pass per entity kind and one sort per list; no input is mutated. */
export function indexSchedule(schedule: Schedule): ScheduleIndex {
  const clients = mapById(schedule.clients);
  const absences = new Map<Id, Absence[]>();
  for (const absence of schedule.absences) {
    const group = absences.get(absence.caregiverId);
    if (group === undefined) absences.set(absence.caregiverId, [absence]);
    else group.push(absence);
  }
  for (const group of absences.values()) {
    group.sort((a, b) => a.start - b.start || compareIds(a.id, b.id));
  }

  const days = new Map<Instant, LocalDate>();
  const dayOf = (instant: Instant): LocalDate => {
    let day = days.get(instant);
    if (day === undefined) {
      day = localDay(instant);
      days.set(instant, day);
    }
    return day;
  };
  const weeks = new Map<LocalDate, Interval>();
  const weekBounds = (instant: Instant): Interval => {
    const day = dayOf(instant);
    let bounds = weeks.get(day);
    if (bounds === undefined) {
      bounds = weekInterval(weekOf(day));
      weeks.set(day, bounds);
    }
    return bounds;
  };

  const caregivers = mapById(schedule.caregivers);
  const clientSets = new Map<Id, ClientSets>();
  const attributeSets = new Map<Id, ReadonlySet<PreferenceTag>>();

  return {
    caregivers,
    clients,
    visits: mapById(schedule.visits),
    lists: assignmentsByCaregiver(schedule),
    absences,
    locate(clientId) {
      const client = clients.get(clientId);
      if (client === undefined) throw new Error(`Unknown client ${clientId}`);
      return client.location;
    },
    clientSets(clientId) {
      let sets = clientSets.get(clientId);
      if (sets === undefined) {
        const client = clients.get(clientId);
        if (client === undefined) throw new Error(`Unknown client ${clientId}`);
        sets = {
          excluded: new Set(client.excludedCaregiverIds),
          past: new Set(client.pastCaregiverIds),
        };
        clientSets.set(clientId, sets);
      }
      return sets;
    },
    attributeSet(caregiverId) {
      let set = attributeSets.get(caregiverId);
      if (set === undefined) {
        const caregiver = caregivers.get(caregiverId);
        if (caregiver === undefined) throw new Error(`Unknown caregiver ${caregiverId}`);
        set = new Set(caregiver.attributes);
        attributeSets.set(caregiverId, set);
      }
      return set;
    },
    dayOf,
    weekBounds,
  };
}
