import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import config from '../vitest.config';
import budgets from '../budgets.json' with { type: 'json' };
import { isValidPin, jobLines } from './support/workflow';

const read = (path: string) => readFileSync(path, 'utf8');
// Config files are read loosely on purpose: the tests assert their shape.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = (path: string): Record<string, any> => JSON.parse(read(path));

const pkg = json('package.json');
const ci = read('.github/workflows/ci.yml');

describe('verify scripts', () => {
  it('chains the CI checks', () => {
    expect(pkg.scripts.verify).toBe(
      'npm run verify:quality && npm run verify:unit && npm run verify:build && npm run verify:e2e && npm run verify:licences',
    );
  });

  it('runs exactly the matching script in each CI job', () => {
    for (const name of ['quality', 'unit', 'build', 'e2e', 'licences']) {
      const runs = jobLines(ci, name)
        .filter((line) => /^\s+- run: /.test(line))
        .map((line) => line.replace(/^\s+- run: /, ''));
      expect(runs).toContain(`npm run verify:${name}`);
      expect(runs.filter((run) => run.startsWith('npm run verify'))).toEqual([
        `npm run verify:${name}`,
      ]);
    }
  });

  it('runs the browser tests with Playwright', () => {
    expect(pkg.scripts['verify:e2e']).toBe('playwright test');
    expect(pkg.scripts['e2e:browsers']).toBe(
      'playwright install --with-deps chromium firefox webkit',
    );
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

  it('defines the CI jobs, each with a timeout', () => {
    for (const name of ['quality', 'unit', 'build', 'e2e', 'licences']) {
      const lines = jobLines(ci, name);
      expect(lines.length, name).toBeGreaterThan(0);
      expect(
        lines.some((line) => /^ {4}timeout-minutes: \d+$/.test(line)),
        name,
      ).toBe(true);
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

  it('reads the Node version from the version file and caches dependencies', () => {
    for (const name of ['quality', 'unit', 'build']) {
      const lines = jobLines(ci, name).join('\n');
      expect(lines).toContain('node-version-file: .nvmrc');
      expect(lines).toContain('cache: npm');
    }
  });

  it('caches the Next.js build cache in the build job', () => {
    const lines = jobLines(ci, 'build').join('\n');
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
