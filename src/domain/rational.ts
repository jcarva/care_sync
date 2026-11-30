import type { Ratio } from './types';

/** Zero and one as ratios in lowest terms. Internal: not re-exported from the entry. */
export const ZERO: Ratio = { num: 0, den: 1 };
export const ONE: Ratio = { num: 1, den: 1 };

const gcd = (a: number, b: number): number => {
  let x = a;
  let y = b;
  while (y !== 0) [x, y] = [y, x % y];
  return x;
};

/** The ratio `num / den` in lowest terms; integers, `num >= 0`, `den > 0`. */
export function ratio(num: number, den: number): Ratio {
  if (num === 0) return ZERO;
  const divisor = gcd(num, den);
  return { num: num / divisor, den: den / divisor };
}

/** Exact integer division for `a >= 0` and `b > 0`. */
export const idiv = (a: number, b: number): number => (a - (a % b)) / b;

/** `round_half_up(weight * value)` in integers: floor((2 * weight * num + den) / (2 * den)). */
export const points = (weight: number, value: Ratio): number =>
  idiv(2 * weight * value.num + value.den, 2 * value.den);
