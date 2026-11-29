/**
 * Decides what the `prepare` step should do about Git hooks.
 *
 * - `skip-disabled`: HUSKY=0, as set in CI.
 * - `skip-no-git`: not inside a Git work tree (for example an unpacked archive).
 * - `keep-existing`: `core.hooksPath` already points at another hook runner; leave it alone.
 * - `install`: nothing is configured yet (or Husky's own folder is), so install the hooks.
 */
export const HUSKY_HOOKS_PATH = '.husky/_';

export function decide({ env, inWorkTree, hooksPath }) {
  if (env.HUSKY === '0') return 'skip-disabled';
  if (!inWorkTree) return 'skip-no-git';
  const current = (hooksPath ?? '').trim();
  if (current !== '' && current !== HUSKY_HOOKS_PATH) return 'keep-existing';
  return 'install';
}
