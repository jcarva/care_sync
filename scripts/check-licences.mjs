import { readFileSync } from 'node:fs';
import { checkLicences } from './lib/licences.mjs';

const [lockPath = 'package-lock.json', policyPath = 'licence-policy.json'] = process.argv.slice(2);
const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
const policy = JSON.parse(readFileSync(policyPath, 'utf8'));
const { problems, counts } = checkLicences(lock, policy);

if (problems.length > 0) {
  console.error('Licence check failed:');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
const summary = Object.entries(counts)
  .sort(([, a], [, b]) => b - a)
  .map(([licence, count]) => `${licence} ${count}`)
  .join(', ');
console.log(`Licence check passed (${total} packages: ${summary}).`);
