/**
 * Closed code registry. Each union is declared once as a `const` array: the
 * array gives the output order and runtime membership, and the type is derived
 * from it, so the two cannot drift.
 */

export const RISK_REASONS = ['absence', 'overlap', 'travel_buffer'] as const;
export type RiskReason = (typeof RISK_REASONS)[number];

export const ELIGIBILITY_CODES = [
  'credential',
  'outside_availability',
  'absence',
  'language',
  'exclusion',
  'overlap',
] as const;
export type EligibilityCode = (typeof ELIGIBILITY_CODES)[number];

export const ASSIGNMENT_BLOCKS = ['frozen', 'same_caregiver', ...ELIGIBILITY_CODES] as const;
export type AssignmentBlock = (typeof ASSIGNMENT_BLOCKS)[number];

export const ASSIGNMENT_WARNINGS = ['travel_before', 'travel_after', 'over_40h'] as const;
export type AssignmentWarning = (typeof ASSIGNMENT_WARNINGS)[number];

export const STEP_FLAGS = ['over_40h'] as const;
export type StepFlag = (typeof STEP_FLAGS)[number];

export const UNCOVERABLE_REASONS = [
  'not_a_target',
  'frozen',
  'search_limit',
  'used_for_higher_priority',
  'no_qualified_caregiver',
  'no_free_caregiver',
] as const;
export type UncoverableReason = (typeof UNCOVERABLE_REASONS)[number];

export const STALE_CODES = [
  'state_changed',
  'frozen',
  ...ELIGIBILITY_CODES,
  'travel_before',
  'travel_after',
  'flag_added',
] as const;
export type StaleCode = (typeof STALE_CODES)[number];

export const STEP_BLOCKS = ['blocked_by_dependency'] as const;
export type StepBlock = (typeof STEP_BLOCKS)[number];

export const SCHEDULE_ERRORS = [
  'invalid_interval',
  'invalid_instant',
  'unnormalised_availability',
  'invalid_location',
  'empty_languages',
  'unknown_reference',
  'duplicate_id',
  'left_open_but_assigned',
  'unknown_code',
] as const;
export type ScheduleError = (typeof SCHEDULE_ERRORS)[number];

export const FACTORS = ['continuity', 'travel', 'preferences', 'workload'] as const;
export type Factor = (typeof FACTORS)[number];

export const LEAVE_OPEN_REASONS = [
  'client_to_be_called',
  'no_qualified_caregiver',
  'other',
] as const;
export type LeaveOpenReason = (typeof LEAVE_OPEN_REASONS)[number];

export const ABSENCE_REASONS = ['sick', 'personal', 'other'] as const;
export type AbsenceReason = (typeof ABSENCE_REASONS)[number];

export const CREDENTIAL_CODES = ['rn', 'lpn', 'psw'] as const;
export type CredentialCode = (typeof CREDENTIAL_CODES)[number];

export const LANGUAGE_CODES = ['en', 'fr'] as const;
export type LanguageCode = (typeof LANGUAGE_CODES)[number];

export const ACUITY_CODES = ['high', 'medium', 'low'] as const;
export type AcuityCode = (typeof ACUITY_CODES)[number];

export const FLEXIBILITY_CODES = ['fixed', 'narrow', 'flexible'] as const;
export type FlexibilityCode = (typeof FLEXIBILITY_CODES)[number];

export const PREFERENCE_TAGS = [
  'pet_friendly',
  'fragrance_free',
  'non_smoker',
  'female_caregiver',
  'male_caregiver',
] as const;
export type PreferenceTag = (typeof PREFERENCE_TAGS)[number];

export const SERVICE_TYPE_CODES = [
  'routine_check',
  'insulin',
  'wound_care',
  'medication',
  'personal_care',
  'meal_prep',
] as const;
export type ServiceTypeCode = (typeof SERVICE_TYPE_CODES)[number];

/** True when `value` is one of `members`. */
export function isMember<T extends string>(members: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (members as readonly string[]).includes(value);
}

/** Ends an exhaustive `switch`: a missing case fails the type check. */
export function assertNever(value: never): never {
  throw new Error(`Unhandled code: ${String(value)}`);
}
