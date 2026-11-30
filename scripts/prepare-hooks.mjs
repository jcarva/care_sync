import { spawnSync } from 'node:child_process';
import { decide } from './lib/prepare-hooks.mjs';

function git(args) {
  const result = spawnSync('git', args, { encoding: 'utf8' });
  return { ok: result.status === 0, out: (result.stdout ?? '').trim() };
}

try {
  const inWorkTree = git(['rev-parse', '--is-inside-work-tree']).out === 'true';
  const hooksPath = inWorkTree ? git(['config', '--get', 'core.hooksPath']).out : '';
  const action = decide({ env: process.env, inWorkTree, hooksPath });

  if (action === 'keep-existing') {
    console.log(`prepare: core.hooksPath is already set (${hooksPath}); leaving it unchanged.`);
  } else if (action === 'install') {
    const { default: husky } = await import('husky');
    const message = husky();
    if (message) console.log(`prepare: ${message}`);
  }
} catch (error) {
  console.log(`prepare: hooks not installed (${error instanceof Error ? error.message : error}).`);
}
process.exit(0);
