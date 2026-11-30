import { describe, expect, it } from 'vitest';
import { compareIds } from './ids';

describe('compareIds', () => {
  it('puts "B" before "a" (code-unit order, not locale order)', () => {
    expect(['a', 'B'].sort(compareIds)).toEqual(['B', 'a']);
  });

  it('returns 0 for equal ids', () => {
    expect(compareIds('x1', 'x1')).toBe(0);
  });

  it('is antisymmetric', () => {
    for (const [a, b] of [
      ['a', 'b'],
      ['a', 'ab'],
      ['', 'a'],
      ['Z', 'a'],
    ] as const) {
      expect(Math.sign(compareIds(a, b))).toBe(-Math.sign(compareIds(b, a)));
      expect(compareIds(a, b)).toBe(-1);
    }
  });

  it('compares UTF-16 code units, not code points', () => {
    // U+1F600 is the surrogate pair 0xD83D 0xDE00, which sorts before U+FFFF.
    expect(compareIds('\u{1F600}', '￿')).toBe(-1);
  });
});
