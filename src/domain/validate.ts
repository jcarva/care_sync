import {
  ABSENCE_REASONS,
  ACUITY_CODES,
  CREDENTIAL_CODES,
  FLEXIBILITY_CODES,
  LANGUAGE_CODES,
  LEAVE_OPEN_REASONS,
  PREFERENCE_TAGS,
  SCHEDULE_ERRORS,
  SERVICE_TYPE_CODES,
  isMember,
} from './codes';
import type { ScheduleError } from './codes';
import { MAX_INSTANT, MIN_INSTANT } from './constants';
import { compareIds } from './ids';
import type { GeoPoint, Id, Interval, Schedule, ScheduleIssue } from './types';
import { MINUTE_MS } from './units';

function isValidInstant(value: number): boolean {
  return (
    Number.isSafeInteger(value) &&
    value % MINUTE_MS === 0 &&
    value >= MIN_INSTANT &&
    value <= MAX_INSTANT
  );
}

function isValidLocation(point: GeoPoint): boolean {
  return (
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lon) &&
    point.lat >= -90 &&
    point.lat <= 90 &&
    point.lon >= -180 &&
    point.lon <= 180
  );
}

/** Checks the values of a schedule and returns every problem, sorted and without repeats. */
export function validateSchedule(schedule: Schedule): ScheduleIssue[] {
  const found: ScheduleIssue[] = [];
  const report = (code: ScheduleError, entityId: Id): void => {
    found.push({ code, entityId });
  };

  /** Reports bad instants, or a bad interval when both boundaries are valid. Returns true when well formed. */
  const checkInterval = (interval: Interval, entityId: Id): boolean => {
    const startOk = isValidInstant(interval.start);
    const endOk = isValidInstant(interval.end);
    if (!startOk || !endOk) {
      report('invalid_instant', entityId);
      return false;
    }
    if (interval.end <= interval.start) {
      report('invalid_interval', entityId);
      return false;
    }
    return true;
  };

  const checkCodes = <T extends string>(
    members: readonly T[],
    values: readonly unknown[],
    entityId: Id,
  ): void => {
    for (const value of values) {
      if (!isMember(members, value)) report('unknown_code', entityId);
    }
  };

  const checkDuplicates = (items: readonly { readonly id: Id }[]): Set<Id> => {
    const seen = new Set<Id>();
    const reported = new Set<Id>();
    for (const { id } of items) {
      if (seen.has(id) && !reported.has(id)) {
        reported.add(id);
        report('duplicate_id', id);
      }
      seen.add(id);
    }
    return seen;
  };

  const caregiverIds = checkDuplicates(schedule.caregivers);
  const clientIds = checkDuplicates(schedule.clients);
  checkDuplicates(schedule.visits);
  checkDuplicates(schedule.absences);

  for (const caregiver of schedule.caregivers) {
    const { id } = caregiver;
    if (!isValidLocation(caregiver.homeLocation)) report('invalid_location', id);
    if (caregiver.languages.length === 0) report('empty_languages', id);
    checkCodes(CREDENTIAL_CODES, [caregiver.credential], id);
    checkCodes(LANGUAGE_CODES, caregiver.languages, id);
    checkCodes(PREFERENCE_TAGS, caregiver.attributes, id);

    const wellFormed = caregiver.availability.filter((window) => checkInterval(window, id));
    const sorted = [...wellFormed].sort((a, b) => a.start - b.start || a.end - b.end);
    let maxEnd = -Infinity;
    for (const window of sorted) {
      if (window.start <= maxEnd) report('unnormalised_availability', id);
      maxEnd = Math.max(maxEnd, window.end);
    }
  }

  for (const client of schedule.clients) {
    const { id } = client;
    if (!isValidLocation(client.location)) report('invalid_location', id);
    if (client.requiredLanguage !== null) checkCodes(LANGUAGE_CODES, [client.requiredLanguage], id);
    checkCodes(PREFERENCE_TAGS, client.preferences, id);
    for (const ref of [...client.excludedCaregiverIds, ...client.pastCaregiverIds]) {
      if (!caregiverIds.has(ref)) report('unknown_reference', id);
    }
  }

  for (const visit of schedule.visits) {
    const { id } = visit;
    checkInterval(visit, id);
    checkCodes(CREDENTIAL_CODES, [visit.requiredCredential], id);
    checkCodes(ACUITY_CODES, [visit.acuity], id);
    checkCodes(FLEXIBILITY_CODES, [visit.flexibility], id);
    checkCodes(SERVICE_TYPE_CODES, [visit.serviceType], id);
    if (visit.leftOpen !== null) checkCodes(LEAVE_OPEN_REASONS, [visit.leftOpen], id);
    if (!clientIds.has(visit.clientId)) report('unknown_reference', id);
    if (visit.assignedCaregiverId !== null) {
      if (!caregiverIds.has(visit.assignedCaregiverId)) report('unknown_reference', id);
      if (visit.leftOpen !== null) report('left_open_but_assigned', id);
    }
  }

  for (const absence of schedule.absences) {
    const { id } = absence;
    checkInterval(absence, id);
    checkCodes(ABSENCE_REASONS, [absence.reason], id);
    if (!caregiverIds.has(absence.caregiverId)) report('unknown_reference', id);
  }

  const rank = (code: ScheduleError): number => SCHEDULE_ERRORS.indexOf(code);
  const sorted = [...found].sort(
    (a, b) => rank(a.code) - rank(b.code) || compareIds(a.entityId, b.entityId),
  );
  return sorted.filter(
    (issue, i) =>
      i === 0 || issue.code !== sorted[i - 1]?.code || issue.entityId !== sorted[i - 1]?.entityId,
  );
}
