import type {
  AbsenceReason,
  AcuityCode,
  CredentialCode,
  FlexibilityCode,
  LanguageCode,
  LeaveOpenReason,
  PreferenceTag,
  ScheduleError,
  ServiceTypeCode,
} from './codes';

export type Id = string;

/** Milliseconds since the epoch (UTC); whole minutes in valid input. */
export type Instant = number;

export interface Interval {
  readonly start: Instant;
  readonly end: Instant;
}

/** A point in decimal degrees (WGS 84). */
export interface GeoPoint {
  readonly lat: number;
  readonly lon: number;
}

export interface Caregiver {
  readonly id: Id;
  readonly credential: CredentialCode;
  readonly languages: readonly LanguageCode[];
  readonly homeLocation: GeoPoint;
  readonly availability: readonly Interval[];
  readonly attributes: readonly PreferenceTag[];
}

export interface Client {
  readonly id: Id;
  readonly location: GeoPoint;
  readonly requiredLanguage: LanguageCode | null;
  readonly preferences: readonly PreferenceTag[];
  readonly excludedCaregiverIds: readonly Id[];
  readonly pastCaregiverIds: readonly Id[];
}

/** A visit with its assignment: the pair of the visit and `assignedCaregiverId`. */
export interface Visit {
  readonly id: Id;
  readonly clientId: Id;
  readonly start: Instant;
  readonly end: Instant;
  readonly requiredCredential: CredentialCode;
  readonly acuity: AcuityCode;
  readonly flexibility: FlexibilityCode;
  readonly serviceType: ServiceTypeCode;
  readonly assignedCaregiverId: Id | null;
  readonly leftOpen: LeaveOpenReason | null;
}

export interface Absence {
  readonly id: Id;
  readonly caregiverId: Id;
  readonly start: Instant;
  readonly end: Instant;
  readonly reason: AbsenceReason;
}

export interface Schedule {
  readonly caregivers: readonly Caregiver[];
  readonly clients: readonly Client[];
  readonly visits: readonly Visit[];
  readonly absences: readonly Absence[];
}

export interface ScheduleIssue {
  readonly code: ScheduleError;
  readonly entityId: Id;
}
