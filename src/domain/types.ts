import type {
  AbsenceReason,
  AcuityCode,
  AssignmentBlock,
  AssignmentWarning,
  CredentialCode,
  Factor,
  FlexibilityCode,
  LanguageCode,
  LeaveOpenReason,
  PreferenceTag,
  RiskReason,
  ScheduleError,
  ServiceTypeCode,
  StepFlag,
} from './codes';

export type Id = string;

/** Milliseconds since the epoch (UTC); whole minutes in valid input. */
export type Instant = number;

/** A calendar date in Toronto, `YYYY-MM-DD`; sorts chronologically as a string. */
export type LocalDate = string;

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

/** Minutes of an interval that fall in the week starting on `week`. */
export interface WeekMinutes {
  readonly week: LocalDate;
  readonly minutes: number;
}

/** The visits of one caregiver that start on one local day, in assignment order. */
export interface DaySequence {
  readonly day: LocalDate;
  readonly visits: readonly Visit[];
}

/** Where a caregiver travels from to reach a visit, and how long it takes. */
export interface PreviousLeg {
  /** The preceding visit, or `null` when the leg starts at the caregiver's home. */
  readonly previousVisitId: Id | null;
  readonly from: GeoPoint;
  readonly minutes: number;
}

/** An assigned visit at risk, with why: reasons in registry order, without repeats. */
export interface AtRiskVisit {
  readonly visitId: Id;
  readonly reasons: readonly RiskReason[];
}

/** An exact non-negative rational in lowest terms: integers, `den >= 1`, `gcd(num, den) = 1`; zero is `{ num: 0, den: 1 }`. */
export interface Ratio {
  readonly num: number;
  readonly den: number;
}

/** One factor of a candidate's score: its exact value, its weight and the points it adds. */
export interface FactorScore {
  readonly factor: Factor;
  readonly value: Ratio;
  readonly weight: number;
  readonly points: number;
}

/**
 * A caregiver who can take a visit, with the total score and its breakdown in factor order,
 * and the guardrail flags of the assignment (registry order; they never change the score).
 */
export interface Candidate {
  readonly caregiverId: Id;
  readonly total: number;
  readonly breakdown: readonly FactorScore[];
  readonly flags: readonly StepFlag[];
}

/** The outcome of checking one manual assignment, each list in registry order. */
export interface AssignmentCheck {
  readonly blocked: readonly AssignmentBlock[];
  readonly warnings: readonly AssignmentWarning[];
}
