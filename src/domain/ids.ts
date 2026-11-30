import type { Id } from './types';

/**
 * The one id order: UTF-16 code units, ascending. Locale-independent, so
 * "B" sorts before "a".
 */
export function compareIds(a: Id, b: Id): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
