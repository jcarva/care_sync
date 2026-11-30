import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { ONE, ZERO, idiv, points, ratio } from './rational';

describe('ratio', () => {
  it('reduces to lowest terms and writes zero as 0/1', () => {
    expect(ratio(48, 60)).toEqual({ num: 4, den: 5 });
    expect(ratio(0, 2400)).toEqual({ num: 0, den: 1 });
    expect(ratio(7, 7)).toEqual(ONE);
    expect(ratio(1, 2400)).toEqual({ num: 1, den: 2400 });
    expect(ZERO).toEqual({ num: 0, den: 1 });
  });

  it('gives the same pair for equal values', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 1, max: 100 }),
        fc.integer({ min: 1, max: 20 }),
        (n, d, k) => {
          expect(ratio(n * k, d * k)).toEqual(ratio(n, d));
        },
      ),
    );
  });
});

describe('idiv', () => {
  it('divides exactly, rounding down', () => {
    expect(idiv(7, 2)).toBe(3);
    expect(idiv(6, 2)).toBe(3);
    expect(idiv(0, 5)).toBe(0);
  });
});

describe('points', () => {
  it('rounds half up', () => {
    expect(points(15, { num: 1, den: 2 })).toBe(8);
    expect(points(20, { num: 1, den: 8 })).toBe(3);
    expect(points(30, { num: 49, den: 60 })).toBe(25);
    expect(points(1, { num: 1, den: 3 })).toBe(0);
    expect(points(1, { num: 2, den: 3 })).toBe(1);
  });

  it('rounds the halves 2.5 and 24.5 up to 3 and 25', () => {
    expect(points(5, { num: 1, den: 2 })).toBe(3);
    expect(points(35, { num: 7, den: 10 })).toBe(25);
  });

  it('gives nothing for zero and the whole weight for one', () => {
    expect(points(35, ZERO)).toBe(0);
    expect(points(35, ONE)).toBe(35);
  });

  it('equals exact round-half-up in big integers', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 100 }),
        fc.integer({ min: 1, max: 2400 }),
        fc.nat(),
        (weight, den, pick) => {
          const num = pick % (den + 1);
          const w = BigInt(weight);
          const expected = (2n * w * BigInt(num) + BigInt(den)) / (2n * BigInt(den));
          expect(points(weight, { num, den })).toBe(Number(expected));
        },
      ),
      { numRuns: 500 },
    );
  });
});
