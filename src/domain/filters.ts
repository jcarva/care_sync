import { ELIGIBILITY_CODES } from './codes';
import type { EligibilityCode } from './codes';
import { CREDENTIAL_RANK } from './constants';
import type { ScheduleIndex } from './lookup';
import type { Caregiver, Visit } from './types';

/**
 * Whether `caregiver` fails each hard filter for `visit`. Every filter is evaluated. The
 * visit's own assignment is not "another visit" for the overlap rule, and travel buffers
 * are not a filter. Internal: not re-exported from the entry.
 */
export function filterResults(
  index: ScheduleIndex,
  visit: Visit,
  caregiver: Caregiver,
): Record<EligibilityCode, boolean> {
  const client = index.clients.get(visit.clientId);
  if (client === undefined) throw new Error(`Unknown client ${visit.clientId}`);
  const absences = index.absences.get(caregiver.id) ?? [];
  const list = index.lists.get(caregiver.id) ?? [];

  return {
    credential: CREDENTIAL_RANK[caregiver.credential] < CREDENTIAL_RANK[visit.requiredCredential],
    outside_availability: !caregiver.availability.some(
      (w) => w.start <= visit.start && visit.end <= w.end,
    ),
    absence: absences.some((a) => a.start < visit.end && visit.start < a.end),
    language:
      client.requiredLanguage !== null && !caregiver.languages.includes(client.requiredLanguage),
    exclusion: index.clientSets(client.id).excluded.has(caregiver.id),
    overlap: list.some((w) => w.id !== visit.id && w.start < visit.end && visit.start < w.end),
  };
}

/** The hard filters that `caregiver` fails for `visit`, in registry order. Internal. */
export function failingFilters(
  index: ScheduleIndex,
  visit: Visit,
  caregiver: Caregiver,
): EligibilityCode[] {
  const failed = filterResults(index, visit, caregiver);
  return ELIGIBILITY_CODES.filter((code) => failed[code]);
}
