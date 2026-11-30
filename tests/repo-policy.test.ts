import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import config from '../vitest.config';
import budgets from '../budgets.json' with { type: 'json' };

const read = (path: string) => readFileSync(path, 'utf8');
// Config files are read loosely on purpose: the tests assert their shape.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = (path: string): Record<string, any> => JSON.parse(read(path));

const pkg = json('package.json');
const ci = read('.github/workflows/ci.yml');

/** Returns the lines of one job block of the workflow. */
function jobLines(name: string): string[] {
  const lines = ci.split('\n');
  const start = lines.findIndex((line) => line === `  ${name}:`);
  expect(start).toBeGreaterThan(-1);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^ {2}\S/.test(line));
  return end === -1 ? rest : rest.slice(0, end);
}

/** A pin is a 40-hex SHA that is not one repeated character, with a non-zero-major version. */
function isValidPin(line: string): boolean {
  const match = /^- uses: [\w.-]+\/[\w.-]+(?:\/[\w.-]+)*@([0-9a-f]{40}) # v(\d+)\.\d+\.\d+$/.exec(
    line.trim(),
  );
  if (!match) return false;
  const [, sha = '', major = '0'] = match;
  return new Set(sha).size > 1 && Number(major) > 0;
}

describe('verify scripts', () => {
  it('chains the CI checks', () => {
    expect(pkg.scripts.verify).toBe(
      'npm run verify:quality && npm run verify:unit && npm run verify:build && npm run verify:licences',
    );
  });

  it('runs exactly the matching script in each CI job', () => {
    for (const name of ['quality', 'unit', 'build', 'licences']) {
      const runs = jobLines(name)
        .filter((line) => /^\s+- run: /.test(line))
        .map((line) => line.replace(/^\s+- run: /, ''));
      expect(runs).toContain(`npm run verify:${name}`);
      expect(runs.filter((run) => run.startsWith('npm run verify'))).toEqual([
        `npm run verify:${name}`,
      ]);
    }
  });

  it('runs the domain tests under three time zones after the coverage run', () => {
    expect(pkg.scripts['verify:unit']).toBe('npm run test:coverage && npm run test:tz');
    expect(pkg.scripts['test:tz']).toBe(
      [
        'DOMAIN_TZ_RUN=1 TZ=UTC npm run test:domain',
        'DOMAIN_TZ_RUN=1 TZ=Europe/Paris npm run test:domain',
        'DOMAIN_TZ_RUN=1 TZ=America/Toronto npm run test:domain',
      ].join(' && '),
    );
    expect(pkg.scripts['test:domain']).toMatch(/^vitest run src\/domain\//);
  });

  it('keeps the prepare script on the hook guard', () => {
    expect(pkg.scripts.prepare).toBe('node scripts/prepare-hooks.mjs');
  });
});

describe('TypeScript', () => {
  it('is strict', () => {
    const { compilerOptions } = json('tsconfig.json');
    expect(compilerOptions.strict).toBe(true);
    expect(compilerOptions.noUncheckedIndexedAccess).toBe(true);
  });
});

describe('CI workflow', () => {
  it('runs on pull requests and on pushes to main', () => {
    expect(ci).toMatch(/^on:\n {2}pull_request:\n {2}push:\n {4}branches: \[main\]$/m);
  });

  it('grants read-only contents access and never widens it', () => {
    expect(ci).toMatch(/^permissions:\n {2}contents: read$/m);
    expect(ci.match(/^ *permissions:/gm)).toHaveLength(1);
  });

  it('defines the three jobs, each with a timeout', () => {
    for (const name of ['quality', 'unit', 'build']) {
      expect(jobLines(name).some((line) => /^ {4}timeout-minutes: \d+$/.test(line))).toBe(true);
    }
  });

  it('cancels superseded pull request runs', () => {
    expect(ci).toMatch(/^concurrency:/m);
    expect(ci).toContain('group: ci-${{ github.event.pull_request.number || github.sha }}');
    expect(ci).toContain("cancel-in-progress: ${{ github.event_name == 'pull_request' }}");
  });

  it('pins every action to a full commit SHA with a version comment', () => {
    const uses = ci.split('\n').filter((line) => /\buses:/.test(line));
    expect(uses.length).toBeGreaterThan(0);
    for (const line of uses) expect(isValidPin(line)).toBe(true);
  });

  it('rejects placeholder pins', () => {
    const real = 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1';
    expect(isValidPin(`- uses: ${real} # v7.0.1`)).toBe(true);
    expect(isValidPin(`- uses: actions/cache@${'0'.repeat(40)} # v6.1.0`)).toBe(false);
    expect(isValidPin(`- uses: actions/cache@${'a'.repeat(40)} # v6.1.0`)).toBe(false);
    expect(isValidPin(`- uses: ${real} # v0.0.0`)).toBe(false);
    expect(isValidPin(`- uses: ${real} # v0.4.1`)).toBe(false);
    expect(isValidPin(`- uses: actions/checkout@v7`)).toBe(false);
  });

  it('reads the Node version from the version file and caches dependencies', () => {
    for (const name of ['quality', 'unit', 'build']) {
      const lines = jobLines(name).join('\n');
      expect(lines).toContain('node-version-file: .nvmrc');
      expect(lines).toContain('cache: npm');
    }
  });

  it('caches the Next.js build cache in the build job', () => {
    const lines = jobLines('build').join('\n');
    expect(lines).toMatch(/uses: actions\/cache\/restore@/);
    expect(lines).toContain('path: .next/cache');
  });

  it('disables Git hooks in CI', () => {
    expect(ci).toMatch(/^env:\n(?: {2}.*\n)*? {2}HUSKY: '0'$/m);
  });
});

describe('budgets', () => {
  const budgets = json('budgets.json');
  const percent = (value: unknown) => typeof value === 'number' && value >= 0 && value <= 100;

  it('has every budget with values in range', () => {
    for (const group of ['global', 'domain']) {
      for (const key of ['lines', 'statements', 'functions', 'branches']) {
        expect(percent(budgets.coverage[group][key])).toBe(true);
      }
    }
    expect(budgets.coverage.domain.glob).toBe('src/domain/**');
    expect(budgets.bundle.firstLoadJsGzipKiB).toBeGreaterThan(0);
    expect(budgets.lighthouse.runs).toBeGreaterThan(0);
    for (const score of [
      ...Object.values(budgets.lighthouse.minScores),
      ...Object.values(budgets.lighthouse.warnScores),
    ]) {
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(1);
    }
    const planner = budgets.plannerResponseTime;
    expect(planner.budgetMs).toBeGreaterThan(0);
    expect(percent(planner.marginPercent)).toBe(true);
    expect(planner.timedRuns).toBeGreaterThan(0);
    expect(planner.runner).toBe('ubuntu-24.04');
  });

  it('feeds the coverage thresholds from the budget file', () => {
    expect(read('vitest.config.ts')).toContain("from './budgets.json'");
    expect(read('vitest.config.ts')).toContain('budgets.coverage.global');
  });

  it('describes every budget in the contributing note', () => {
    const note = read('CONTRIBUTING.md');
    expect(note).toMatch(/^## Budgets$/m);
    for (const key of Object.keys(budgets)) expect(note).toContain(`\`${key}\``);
  });
});

describe('coverage thresholds', () => {
  it('enforces the domain budget on the domain folder and keeps the global one', () => {
    const { glob, ...domain } = budgets.coverage.domain;
    const thresholds = config.test?.coverage?.thresholds as Record<string, unknown>;
    expect(glob).toBe('src/domain/**');
    expect(thresholds[glob]).toEqual(domain);
    expect(domain).toEqual({ lines: 95, statements: 95, functions: 95, branches: 90 });
    for (const [key, value] of Object.entries(budgets.coverage.global)) {
      expect(thresholds[key]).toBe(value);
    }
  });
});

describe('dependencies', () => {
  it('pins fast-check exactly', () => {
    expect(pkg.devDependencies['fast-check']).toBe('4.10.2');
  });
});
