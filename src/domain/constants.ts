import type { AcuityCode, CredentialCode, Factor } from './codes';

/** Time zone of every local-day and week computation. */
export const TIME_ZONE = 'America/Toronto';

/** Start of the week in local time; weekday 0 is Sunday (as `Date#getUTCDay`). */
export const WEEK_START = { weekday: 0, minuteOfDay: 0 } as const;

/** Earliest supported instant: 2000-01-01T00:00Z. Validation rejects anything earlier. */
export const MIN_INSTANT = 946_684_800_000;
/** Latest supported instant: 2100-01-01T00:00Z. Validation rejects anything later. */
export const MAX_INSTANT = 4_102_444_800_000;

/** Weekly hours limit, in minutes (40 h). */
export const OVERTIME_LIMIT_MIN = 2400;
/** How many times one target visit may be moved by a plan. */
export const MAX_MOVES_PER_TARGET = 2;
export const EARTH_RADIUS_M = 6_371_000;
export const SPEED_KMH = 25;
export const TRAVEL_CAP_MIN = 60;
export const PLANNER_MAX_EVALUATIONS = 50_000;

/** Scoring weights; every one is positive and they sum to 100. */
export const WEIGHTS = {
  continuity: 35,
  travel: 30,
  preferences: 15,
  workload: 20,
} as const satisfies Record<Factor, number>;

export const CREDENTIAL_RANK = { rn: 3, lpn: 2, psw: 1 } as const satisfies Record<
  CredentialCode,
  number
>;

export const ACUITY_RANK = { high: 3, medium: 2, low: 1 } as const satisfies Record<
  AcuityCode,
  number
>;
