import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');
// Config files are read loosely on purpose: the tests assert their shape.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = (path: string): Record<string, any> => JSON.parse(read(path));

const pkg = json('package.json');
const lock = json('package-lock.json');
const policy = json('licence-policy.json');
const ci = read('.github/workflows/ci.yml');
const codeql = read('.github/workflows/codeql.yml');
const dependabot = read('.github/dependabot.yml');

/** Lines of a top-level job (two-space indent) in a workflow. */
function jobLines(workflow: string, name: string): string[] {
  const lines = workflow.split('\n');
  const start = lines.findIndex((line) => line === `  ${name}:`);
  expect(start).toBeGreaterThan(-1);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^ {2}\S/.test(line));
  return end === -1 ? rest : rest.slice(0, end);
}

/** A pin is `owner/repo[/path]@<40-hex> # vX.Y.Z` where the SHA is not one repeated character. */
function isValidPin(line: string): boolean {
  const match = /^- uses: [\w.-]+\/[\w.-]+(?:\/[\w./-]+)?@([0-9a-f]{40}) # v\d+\.\d+\.\d+$/.exec(
    line.trim(),
  );
  return match !== null && new Set(match[1]).size > 1;
}

describe('licences job', () => {
  const lines = jobLines(ci, 'licences').join('\n');

  it('runs the licence script with a timeout and the pinned Node version', () => {
    expect(lines).toMatch(/^ {4}timeout-minutes: \d+$/m);
    expect(lines).toContain('node-version-file: .nvmrc');
    expect(lines).toContain('persist-credentials: false');
    expect(lines).toMatch(/^ {6}- run: npm run verify:licences$/m);
  });

  it('adds no permissions of its own', () => {
    expect(lines).not.toContain('permissions:');
  });
});

describe('CodeQL workflow', () => {
  it('runs on pull requests, pushes to main and a weekly schedule', () => {
    expect(codeql).toMatch(/^ {2}pull_request:$/m);
    expect(codeql).toMatch(/^ {2}push:\n {4}branches: \[main\]$/m);
    expect(codeql).toMatch(/^ {2}schedule:\n {4}- cron: '[^']+'$/m);
  });

  it('is read-only at the top and gives the job contents: read and security-events: write', () => {
    expect(codeql).toMatch(/^permissions:\n {2}contents: read$/m);
    const job = jobLines(codeql, 'analyze').join('\n');
    expect(job).toMatch(
      /^ {4}permissions:\n {6}contents: read\n {6}security-events: write\n {4}\S/m,
    );
    expect(codeql.match(/^ *permissions:/gm)).toHaveLength(2);
    expect(job).toMatch(/^ {4}timeout-minutes: \d+$/m);
  });

  it('analyses JavaScript and TypeScript', () => {
    expect(codeql).toContain('languages: javascript-typescript');
  });

  it('pins every action, with init and analyze on the same commit', () => {
    const uses = codeql.split('\n').filter((line) => /\buses:/.test(line));
    expect(uses.length).toBe(3);
    for (const line of uses) expect(isValidPin(line)).toBe(true);
    const sha = (action: string) =>
      new RegExp(`${action}@([0-9a-f]{40})`).exec(codeql)?.[1] ?? 'missing';
    expect(sha('codeql-action/init')).toBe(sha('codeql-action/analyze'));
    expect(codeql).toMatch(
      /actions\/checkout@[0-9a-f]{40} # v\d+\.\d+\.\d+\n\s+with:\n\s+persist-credentials: false/,
    );
  });

  it('rejects placeholder or unpinned references', () => {
    const sha = '3d3c42e5aac5ba805825da76410c181273ba90b1';
    expect(isValidPin(`- uses: github/codeql-action/init@${sha} # v4.39.3`)).toBe(true);
    expect(isValidPin(`- uses: github/codeql-action/init@${'a'.repeat(40)} # v4.39.3`)).toBe(false);
    expect(isValidPin('- uses: github/codeql-action/init@v4')).toBe(false);
  });
});

describe('Dependabot configuration', () => {
  it('is version 2 and covers exactly npm and GitHub Actions', () => {
    expect(dependabot).toMatch(/^version: 2$/m);
    const ecosystems = [...dependabot.matchAll(/package-ecosystem: (\S+)/g)].map((m) => m[1]);
    expect(ecosystems).toEqual(['npm', 'github-actions']);
  });

  it('checks weekly with a cooldown and groups minor and patch updates', () => {
    const blocks = dependabot.split(/^ {2}- package-ecosystem:/m).slice(1);
    expect(blocks).toHaveLength(2);
    for (const block of blocks) {
      expect(block).toMatch(/^ {4}directory: \/$/m);
      expect(block).toMatch(/interval: weekly/);
      expect(block).toMatch(/default-days: 14/);
      expect(block).toMatch(/update-types:\n\s+- minor\n\s+- patch/);
    }
  });

  const majorIgnores = (block: string): string[] =>
    [
      ...block.matchAll(
        /- dependency-name: (\S+)\n\s+update-types:\n\s+- version-update:semver-major(?:\n|$)/g,
      ),
    ]
      .map((m) => m[1] ?? '')
      .sort();
  const blocks = () => dependabot.split(/^ {2}- package-ecosystem:/m).slice(1);

  it('holds major updates of eslint and typescript in the npm block', () => {
    const [npm = '', actions = ''] = blocks();
    expect(majorIgnores(npm)).toEqual(['eslint', 'typescript']);
    expect(majorIgnores(actions)).toEqual([]);
  });

  it('notices when a major-update hold is removed', () => {
    const [npm = ''] = blocks();
    const stripped = npm.replace(
      /\s+- dependency-name: typescript\n\s+update-types:\n\s+- version-update:semver-major/,
      '',
    );
    expect(stripped).not.toBe(npm);
    expect(majorIgnores(stripped)).toEqual(['eslint']);

    const minorOnly =
      '- dependency-name: eslint\n  update-types:\n    - version-update:semver-minor\n';
    expect(majorIgnores(minorOnly)).toEqual([]);
  });
});

describe('third-party notices', () => {
  const notices = read('THIRD_PARTY_NOTICES.md');

  it('has the three sections', () => {
    expect(existsSync('THIRD_PARTY_NOTICES.md')).toBe(true);
    for (const heading of ['Assets', 'Software in the site', 'Data used at build time']) {
      expect(notices).toMatch(new RegExp(`^## ${heading}$`, 'm'));
    }
  });

  it('names every runtime dependency', () => {
    for (const name of Object.keys(pkg.dependencies)) expect(notices).toContain(`\`${name}\``);
  });

  it('credits every package whose licence requires attribution', () => {
    for (const exception of policy.exceptions) {
      if (!exception.licence.startsWith('CC-BY')) continue;
      for (const name of exception.packages) expect(notices).toContain(`\`${name}\``);
    }
  });
});

describe('licence policy', () => {
  it('allows no copyleft or attribution-required licence by default', () => {
    for (const id of policy.allowed) expect(id).not.toMatch(/GPL|MPL|SSPL|EUPL|CC-BY/);
  });

  it('keeps the development-only list apart from the allowed list', () => {
    for (const id of policy.devOnly) expect(policy.allowed).not.toContain(id);
  });

  it('gives every exception a reason', () => {
    for (const exception of policy.exceptions) {
      expect(exception.reason.trim().length).toBeGreaterThan(0);
    }
  });
});

describe('minimatch advisory (GHSA-g3hv-75wg-m249)', () => {
  it('overrides minimatch under typescript-estree', () => {
    expect(pkg.overrides['@typescript-eslint/typescript-estree'].minimatch).toBe('11.0.8');
  });

  it('has no locked minimatch in the affected range 7.0.0 to 11.0.0', () => {
    const versions = Object.entries(lock.packages)
      .filter(([path]) => path.endsWith('node_modules/minimatch'))
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .map(([, entry]) => (entry as any).version as string);
    expect(versions.length).toBeGreaterThan(0);
    for (const version of versions) {
      const [major = 0, minor = 0, patch = 0] = version.split('.').map(Number);
      const affected = major >= 7 && (major < 11 || (major === 11 && minor === 0 && patch === 0));
      expect(affected, version).toBe(false);
    }
  });
});
