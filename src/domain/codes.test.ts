import { describe, expect, it } from 'vitest';
import {
  ABSENCE_REASONS,
  ACUITY_CODES,
  ASSIGNMENT_BLOCKS,
  ASSIGNMENT_WARNINGS,
  CREDENTIAL_CODES,
  ELIGIBILITY_CODES,
  FACTORS,
  FLEXIBILITY_CODES,
  LANGUAGE_CODES,
  LEAVE_OPEN_REASONS,
  PREFERENCE_TAGS,
  RISK_REASONS,
  SCHEDULE_ERRORS,
  SERVICE_TYPE_CODES,
  STALE_CODES,
  STEP_BLOCKS,
  STEP_FLAGS,
  UNCOVERABLE_REASONS,
  assertNever,
  isMember,
} from './codes';
import type { RiskReason, ScheduleError } from './codes';

/** Each `handled` object lists every member: a new member without a key fails the type check. */
const risk = { absence: true, overlap: true, travel_buffer: true } satisfies Record<
  RiskReason,
  true
>;

// @ts-expect-error travel_buffer is missing
const incompleteRisk = { absence: true, overlap: true } satisfies Record<RiskReason, true>;

function describeRisk(reason: RiskReason): string {
  switch (reason) {
    case 'absence':
    case 'overlap':
    case 'travel_buffer':
      return reason;
    default:
      return assertNever(reason);
  }
}

function describeRiskIncomplete(reason: RiskReason): string {
  switch (reason) {
    case 'absence':
    case 'overlap':
      return reason;
    default:
      // @ts-expect-error travel_buffer is not handled, so `reason` is not `never`
      return assertNever(reason);
  }
}

function describeError(error: ScheduleError): number {
  switch (error) {
    case 'invalid_interval':
      return 0;
    case 'invalid_instant':
      return 1;
    case 'unnormalised_availability':
      return 2;
    case 'invalid_location':
      return 3;
    case 'empty_languages':
      return 4;
    case 'unknown_reference':
      return 5;
    case 'duplicate_id':
      return 6;
    case 'left_open_but_assigned':
      return 7;
    case 'unknown_code':
      return 8;
    default:
      return assertNever(error);
  }
}

describe('code registry', () => {
  it('lists every union in spec order', () => {
    expect(RISK_REASONS).toEqual(['absence', 'overlap', 'travel_buffer']);
    expect(ELIGIBILITY_CODES).toEqual([
      'credential',
      'outside_availability',
      'absence',
      'language',
      'exclusion',
      'overlap',
    ]);
    expect(ASSIGNMENT_WARNINGS).toEqual(['travel_before', 'travel_after', 'over_40h']);
    expect(STEP_FLAGS).toEqual(['over_40h']);
    expect(UNCOVERABLE_REASONS).toEqual([
      'not_a_target',
      'frozen',
      'search_limit',
      'used_for_higher_priority',
      'no_qualified_caregiver',
      'no_free_caregiver',
    ]);
    expect(STEP_BLOCKS).toEqual(['blocked_by_dependency']);
    expect(SCHEDULE_ERRORS).toEqual([
      'invalid_interval',
      'invalid_instant',
      'unnormalised_availability',
      'invalid_location',
      'empty_languages',
      'unknown_reference',
      'duplicate_id',
      'left_open_but_assigned',
      'unknown_code',
    ]);
    expect(FACTORS).toEqual(['continuity', 'travel', 'preferences', 'workload']);
    expect(LEAVE_OPEN_REASONS).toEqual(['client_to_be_called', 'no_qualified_caregiver', 'other']);
    expect(ABSENCE_REASONS).toEqual(['sick', 'personal', 'other']);
    expect(CREDENTIAL_CODES).toEqual(['rn', 'lpn', 'psw']);
    expect(LANGUAGE_CODES).toEqual(['en', 'fr']);
    expect(ACUITY_CODES).toEqual(['high', 'medium', 'low']);
    expect(FLEXIBILITY_CODES).toEqual(['fixed', 'narrow', 'flexible']);
    expect(PREFERENCE_TAGS).toEqual([
      'pet_friendly',
      'fragrance_free',
      'non_smoker',
      'female_caregiver',
      'male_caregiver',
    ]);
    expect(SERVICE_TYPE_CODES).toEqual([
      'routine_check',
      'insulin',
      'wound_care',
      'medication',
      'personal_care',
      'meal_prep',
    ]);
  });

  it('builds the composite unions from the eligibility codes', () => {
    expect(ASSIGNMENT_BLOCKS).toEqual(['frozen', 'same_caregiver', ...ELIGIBILITY_CODES]);
    expect(STALE_CODES).toEqual([
      'state_changed',
      'frozen',
      ...ELIGIBILITY_CODES,
      'travel_before',
      'travel_after',
      'flag_added',
    ]);
  });

  it('pins the member order of a total map and rejects a missing key at compile time', () => {
    expect(Object.keys(risk)).toEqual([...RISK_REASONS]);
    expect(Object.keys(incompleteRisk)).toHaveLength(2);
  });

  it('maps every member through an exhaustive switch', () => {
    expect(SCHEDULE_ERRORS.map(describeError)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(RISK_REASONS.map(describeRisk)).toEqual([...RISK_REASONS]);
  });

  it('throws when assertNever is reached', () => {
    expect(() => describeRiskIncomplete('travel_buffer')).toThrow('Unhandled code: travel_buffer');
  });

  it('isMember accepts members and rejects other values', () => {
    expect(isMember(CREDENTIAL_CODES, 'rn')).toBe(true);
    expect(isMember(CREDENTIAL_CODES, 'doctor')).toBe(false);
    expect(isMember(CREDENTIAL_CODES, null)).toBe(false);
    expect(isMember(CREDENTIAL_CODES, 3)).toBe(false);
  });
});
