import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkLicences, isAllowed, parseLicence } from './licences.mjs';

const policy = {
  allowed: ['MIT', 'Apache-2.0', 'ISC'],
  devOnly: ['MPL-2.0'],
  exceptions: [],
};

function lockOf(packages) {
  return { lockfileVersion: 3, packages: { '': { name: 'root' }, ...packages } };
}

function problemsFor(license, entry = {}, custom = policy) {
  const lock = lockOf({ 'node_modules/a': { version: '1.0.0', license, ...entry } });
  return checkLicences(lock, custom).problems;
}

describe('parseLicence', () => {
  it('parses ids, operators, parentheses and WITH', () => {
    expect(parseLicence('MIT')).toEqual({ id: 'MIT' });
    expect(parseLicence('A AND B OR C')).toEqual({
      op: 'OR',
      left: { op: 'AND', left: { id: 'A' }, right: { id: 'B' } },
      right: { id: 'C' },
    });
    expect(parseLicence('(A OR B) AND C')?.op).toBe('AND');
    expect(parseLicence('GPL-2.0-only WITH Classpath-exception-2.0')).toEqual({
      id: 'GPL-2.0-only WITH Classpath-exception-2.0',
    });
  });

  it('rejects malformed expressions', () => {
    for (const text of ['', '(MIT', 'MIT)', 'MIT AND', 'AND MIT', 'MIT or ISC', 'A WITH', 'A B']) {
      expect(parseLicence(text)).toBeNull();
    }
  });
});

describe('isAllowed', () => {
  it('treats a missing tree as not allowed', () => {
    expect(isAllowed(null, new Set(['MIT']))).toBe(false);
  });
});

describe('checkLicences: disallowed licences', () => {
  it.each([
    ['GPL-3.0-only', {}],
    ['GPL-3.0-only', { dev: true }],
    ['AGPL-3.0-only', {}],
    [undefined, {}],
    [{ type: 'MIT' }, {}],
    ['SEE LICENSE IN LICENSE', {}],
    ['UNLICENSED', {}],
    ['LicenseRef-custom', {}],
    ['MIT AND GPL-2.0-only', {}],
    ['(GPL-2.0-only OR LGPL-2.1-only)', {}],
    ['(MIT', {}],
    ['MIT or GPL-3.0-only', {}],
    ['GPL-2.0-only WITH Classpath-exception-2.0', {}],
    ['MPL-2.0', {}],
    ['MPL-2.0', { devOptional: true }],
    ['LGPL-3.0-or-later', {}],
    ['GPL-2.0-only AND MIT', {}],
  ])('fails %j with %j', (license, entry) => {
    const problems = problemsFor(license, entry);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('node_modules/a@1.0.0');
  });

  it('says when a licence is only allowed for development dependencies', () => {
    expect(problemsFor('MPL-2.0')[0]).toContain('for runtime dependencies');
  });
});

describe('checkLicences: allowed licences', () => {
  it.each([
    ['MIT', {}],
    ['(MIT OR GPL-3.0-only)', {}],
    ['GPL-3.0-only OR MIT', {}],
    ['Apache-2.0 AND MIT', {}],
    ['MPL-2.0', { dev: true }],
  ])('passes %j with %j', (license, entry) => {
    expect(problemsFor(license, entry)).toEqual([]);
  });

  it('skips the root entry and links, and reports the innermost package name', () => {
    const lock = lockOf({
      'node_modules/linked': { resolved: 'packages/x', link: true },
      'node_modules/a/node_modules/b': { version: '2.0.0', license: 'MIT' },
    });
    const result = checkLicences(lock, policy);
    expect(result.problems).toEqual([]);
    expect(result.counts).toEqual({ MIT: 1 });
  });

  it('allows a licence for the packages named in an exception', () => {
    const custom = {
      ...policy,
      exceptions: [{ licence: 'LGPL-3.0-or-later', packages: ['b'], reason: 'Optional binary.' }],
    };
    const lock = lockOf({
      'node_modules/a/node_modules/b': {
        version: '1.0.0',
        license: 'Apache-2.0 AND LGPL-3.0-or-later',
      },
    });
    expect(checkLicences(lock, custom).problems).toEqual([]);
  });
});

describe('checkLicences: exception scope', () => {
  it('applies an exception only to its named packages', () => {
    const custom = {
      ...policy,
      exceptions: [{ licence: 'LGPL-3.0-or-later', packages: ['other'], reason: 'x' }],
    };
    const lock = lockOf({
      'node_modules/other': { version: '1.0.0', license: 'LGPL-3.0-or-later' },
      'node_modules/a': { version: '1.0.0', license: 'LGPL-3.0-or-later' },
    });
    const { problems } = checkLicences(lock, custom);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('node_modules/a@');
  });
});

describe('checkLicences: exception sets per package', () => {
  it('keeps the exception and the dev-only allowance separate for each package', () => {
    const custom = {
      ...policy,
      exceptions: [{ licence: 'LGPL-3.0-or-later', packages: ['named'], reason: 'x' }],
    };
    const lock = lockOf({
      'node_modules/named': { version: '1.0.0', license: 'LGPL-3.0-or-later' },
      'node_modules/default-dev': { version: '1.0.0', license: 'MPL-2.0', dev: true },
      'node_modules/plain': { version: '1.0.0', license: 'LGPL-3.0-or-later' },
      'node_modules/plain-runtime': { version: '1.0.0', license: 'MPL-2.0' },
    });
    const { problems } = checkLicences(lock, custom);
    expect(problems).toEqual([
      'node_modules/plain@1.0.0: licence "LGPL-3.0-or-later" is not allowed',
      'node_modules/plain-runtime@1.0.0: licence "MPL-2.0" is not allowed for runtime dependencies',
    ]);
  });
});

describe('checkLicences: exception with a dev-only licence', () => {
  it('allows an exception licence with a dev-only licence for a named dev dependency and gives the runtime message otherwise', () => {
    const custom = {
      ...policy,
      exceptions: [
        { licence: 'LGPL-3.0-or-later', packages: ['named', 'named-runtime'], reason: 'x' },
      ],
    };
    const expression = 'LGPL-3.0-or-later AND MPL-2.0';
    const lock = lockOf({
      'node_modules/named': { version: '1.0.0', license: expression, dev: true },
      'node_modules/named-runtime': { version: '1.0.0', license: expression },
    });
    const { problems } = checkLicences(lock, custom);
    expect(problems).toEqual([
      `node_modules/named-runtime@1.0.0: licence "${expression}" is not allowed for runtime dependencies`,
    ]);
  });
});

describe('checkLicences: paths without node_modules', () => {
  it('uses the whole path as the package name for a workspace entry', () => {
    const custom = {
      ...policy,
      exceptions: [{ licence: 'LGPL-3.0-or-later', packages: ['packages/x'], reason: 'Local.' }],
    };
    const lock = lockOf({ 'packages/x': { version: '1.0.0', license: 'LGPL-3.0-or-later' } });
    expect(checkLicences(lock, custom).problems).toEqual([]);
    const wrongName = { ...custom, exceptions: [{ ...custom.exceptions[0], packages: ['x'] }] };
    const { problems } = checkLicences(lock, wrongName);
    expect(problems.join('\n')).toContain('packages/x@1.0.0');
  });
});

describe('checkLicences: unusable lockfiles', () => {
  it.each([
    ['an old lockfile version', { lockfileVersion: 1, packages: { '': {}, 'node_modules/a': {} } }],
    ['no lockfile version', { packages: { '': {}, 'node_modules/a': {} } }],
    ['no packages map', { lockfileVersion: 3 }],
    ['only the root entry', { lockfileVersion: 3, packages: { '': { name: 'root' } } }],
    ['only links', { lockfileVersion: 3, packages: { '': {}, 'node_modules/l': { link: true } } }],
  ])('fails closed for %s', (_name, lock) => {
    const { problems } = checkLicences(lock, policy);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('lockfile:');
  });
});

describe('checkLicences: policy sanity', () => {
  const exception = { licence: 'CC-BY-4.0', packages: ['data'], reason: 'Build-time data.' };
  const dataLock = (license) => lockOf({ 'node_modules/data': { version: '1.0.0', license } });

  it('accepts a valid exception', () => {
    expect(
      checkLicences(dataLock('CC-BY-4.0'), { ...policy, exceptions: [exception] }).problems,
    ).toEqual([]);
  });

  it('fails an exception for a package that is not in the lockfile', () => {
    const lock = lockOf({ 'node_modules/a': { version: '1.0.0', license: 'MIT' } });
    const { problems } = checkLicences(lock, { ...policy, exceptions: [exception] });
    expect(problems.join('\n')).toContain('"data" is stale');
  });

  it('fails an exception whose package no longer has that licence', () => {
    const { problems } = checkLicences(dataLock('MIT'), { ...policy, exceptions: [exception] });
    expect(problems.join('\n')).toContain('no longer includes CC-BY-4.0');
  });

  it('fails an exception without a reason', () => {
    const { problems } = checkLicences(dataLock('CC-BY-4.0'), {
      ...policy,
      exceptions: [{ ...exception, reason: ' ' }],
    });
    expect(problems.join('\n')).toContain('has no reason');
  });
});

describe('the repository policy and lockfile', () => {
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
  const realPolicy = JSON.parse(readFileSync('licence-policy.json', 'utf8'));

  it('passes as committed', () => {
    expect(checkLicences(lock, realPolicy).problems).toEqual([]);
  });

  it('reports a package whose licence is changed to a disallowed one', () => {
    const mutated = structuredClone(lock);
    mutated.packages['node_modules/react'].license = 'GPL-3.0-only';
    const { problems } = checkLicences(mutated, realPolicy);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('node_modules/react@');
    expect(problems[0]).toContain('GPL-3.0-only');
  });

  describe('command line', () => {
    let dir = '';
    beforeAll(() => {
      dir = mkdtempSync(join(tmpdir(), 'licences-'));
    });
    afterAll(() => {
      rmSync(dir, { recursive: true, force: true });
    });
    const run = (lockPath) =>
      spawnSync('node', ['scripts/check-licences.mjs', lockPath], { encoding: 'utf8' });

    it('exits 1 and names the package for a disallowed licence', () => {
      const mutated = structuredClone(lock);
      mutated.packages['node_modules/react'].license = 'GPL-3.0-only';
      const path = join(dir, 'bad.json');
      writeFileSync(path, JSON.stringify(mutated));
      const result = run(path);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('node_modules/react@');
    });

    it('exits 0 with a summary for the unmodified lockfile', () => {
      const path = join(dir, 'good.json');
      writeFileSync(path, JSON.stringify(lock));
      const result = run(path);
      expect(result.status).toBe(0);
      expect(result.stdout).toContain('Licence check passed');
    });
  });
});
