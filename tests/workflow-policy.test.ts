import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const dir = '.github/workflows';
const workflowFiles = (): string[] => readdirSync(dir).filter((name) => name.endsWith('.yml'));
const readWorkflow = (name: string): string => readFileSync(`${dir}/${name}`, 'utf8');

/** Returns the lines of one job block of a workflow. */
function jobLines(text: string, name: string): string[] {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line === `  ${name}:`);
  if (start === -1) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^ {2}\S/.test(line));
  return end === -1 ? rest : rest.slice(0, end);
}

/** Splits job lines into step blocks, each starting at a `      - ` line. */
function steps(lines: string[]): string[] {
  const blocks: string[] = [];
  for (const line of lines) {
    if (line.startsWith('      - ')) blocks.push(line);
    else if (blocks.length > 0 && line.startsWith('        ')) {
      blocks[blocks.length - 1] += `\n${line}`;
    }
  }
  return blocks;
}

/** Returns the text of the `on:` block. */
function triggers(text: string): string {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line === 'on:');
  if (start === -1) return '';
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^\S/.test(line));
  return (end === -1 ? rest : rest.slice(0, end)).join('\n');
}

/** A pin is `owner/repo[/path]@<40-hex SHA>` plus a `# vX.Y.Z` comment, not a placeholder. */
function isValidPin(line: string): boolean {
  const match =
    /^(?:- )?uses: [\w.-]+\/[\w.-]+(?:\/[\w.-]+)*@([0-9a-f]{40}) # v(\d+)\.\d+\.\d+$/.exec(
      line.trim(),
    );
  if (!match) return false;
  const [, sha = '', major = '0'] = match;
  return new Set(sha).size > 1 && Number(major) > 0;
}

/** Lists the ways a workflow breaks the Next build cache policy. */
function cacheViolations(text: string): string[] {
  const found: string[] = [];
  const pushLimitedToMain = !/^ {2}push:/m.test(triggers(text))
    ? true
    : /^ {2}push:\n {4}branches: \[main\]$/m.test(triggers(text));
  const all = text.split('\n').filter((line) => /^ {6}- /.test(line) || /^ {8}\S/.test(line));
  const blocks = steps(all);
  if (text.split('\n').some((line) => /uses:\s*['"]?actions\/cache@/.test(line))) {
    found.push('combined actions/cache step');
  }
  if (
    /actions\/cache\/save/.test(text) &&
    !blocks.some((b) => /uses: actions\/cache\/save@/.test(b))
  ) {
    found.push('save step not parsed');
  }
  for (const block of blocks) {
    if (/uses: actions\/cache\/save@/.test(block)) {
      const condition = /^ +if: (.*)$/m.exec(block)?.[1] ?? '';
      if (!condition.includes("github.event_name == 'push'")) found.push('save without push guard');
      if (!condition.includes("github.ref == 'refs/heads/main'")) {
        found.push('save without main guard');
      }
      if (condition.includes('||')) found.push('save guard uses ||');
      if (!pushLimitedToMain) found.push('save in a workflow with an unfiltered push trigger');
    }
  }
  return found;
}

const SHA = '55cc8345863c7cc4c66a329aec7e433d2d1c52a9';
const guard =
  "github.event_name == 'push' && github.ref == 'refs/heads/main' && steps.c.outputs.cache-hit != 'true'";

const fixture = (on: string, stepsText: string): string =>
  `name: X\non:\n${on}\njobs:\n  build:\n    runs-on: ubuntu-24.04\n    steps:\n${stepsText}\n`;
const restore = `      - uses: actions/cache/restore@${SHA} # v6.1.0\n        id: c\n        with:\n          path: .next/cache`;
const save = (condition?: string): string =>
  `      - uses: actions/cache/save@${SHA} # v6.1.0\n${condition ? `        if: ${condition}\n` : ''}        with:\n          path: .next/cache`;
const onMain = '  pull_request:\n  push:\n    branches: [main]';

describe('cache policy predicate', () => {
  it('blocks the combined read-write cache action', () => {
    const text = fixture(onMain, `      - uses: actions/cache@${SHA} # v6.1.0`);
    expect(cacheViolations(text)).toContain('combined actions/cache step');
  });

  it('blocks a combined cache action on any line, even quoted', () => {
    const text = fixture(onMain, `      - name: x\n        uses: 'actions/cache@${SHA}' # v6.1.0`);
    expect(cacheViolations(text)).toContain('combined actions/cache step');
  });

  it('flags a save mention that no step block parses', () => {
    const text = fixture(onMain, `      - run: echo\n  # uses actions/cache/save later`);
    expect(cacheViolations(text)).toContain('save step not parsed');
  });

  it('blocks a save without a condition', () => {
    expect(cacheViolations(fixture(onMain, save()))).toContain('save without push guard');
  });

  it('blocks a save guarded by the event only', () => {
    const text = fixture(onMain, save("github.event_name == 'push'"));
    expect(cacheViolations(text)).toEqual(['save without main guard']);
  });

  it('blocks a save whose guard can be satisfied by a pull request', () => {
    const text = fixture(
      onMain,
      save("github.ref == 'refs/heads/main' || github.event_name == 'pull_request'"),
    );
    expect(cacheViolations(text)).toContain('save guard uses ||');
    expect(cacheViolations(text)).toContain('save without push guard');
  });

  it('blocks a guarded save when the push trigger has no branch filter', () => {
    const text = fixture('  pull_request:\n  push:', save(guard));
    expect(cacheViolations(text)).toEqual(['save in a workflow with an unfiltered push trigger']);
  });

  it('allows a restore on its own', () => {
    expect(cacheViolations(fixture(onMain, restore))).toEqual([]);
  });

  it('allows a restore plus a save guarded to pushes on main', () => {
    expect(cacheViolations(fixture(onMain, `${restore}\n${save(guard)}`))).toEqual([]);
  });
});

describe('workflow files', () => {
  it('finds the workflows', () => {
    expect(workflowFiles()).toEqual(expect.arrayContaining(['ci.yml', 'deploy.yml']));
  });

  it('keeps the cache policy in every workflow', () => {
    for (const name of workflowFiles()) expect(cacheViolations(readWorkflow(name))).toEqual([]);
  });

  it('pins every action to a full commit SHA with a version comment', () => {
    for (const name of workflowFiles()) {
      const uses = readWorkflow(name)
        .split('\n')
        .filter((line) => /\buses:/.test(line));
      for (const line of uses) expect(isValidPin(line), `${name}: ${line}`).toBe(true);
    }
  });

  it('accepts sub-action pins and rejects placeholders', () => {
    expect(isValidPin(`- uses: actions/cache/restore@${SHA} # v6.1.0`)).toBe(true);
    expect(isValidPin(`- uses: actions/cache/restore@${'0'.repeat(40)} # v6.1.0`)).toBe(false);
  });

  it('gives every job a timeout', () => {
    for (const name of workflowFiles()) {
      const text = readWorkflow(name);
      const jobsAt = text.split('\n').indexOf('jobs:');
      const names = text
        .split('\n')
        .slice(jobsAt + 1)
        .filter((line) => /^ {2}[\w-]+:$/.test(line))
        .map((line) => line.trim().slice(0, -1));
      expect(names.length).toBeGreaterThan(0);
      for (const job of names) {
        const lines = jobLines(text, job);
        expect(
          lines.some((line) => /^ {4}timeout-minutes: \d+$/.test(line)),
          `${name}: ${job}`,
        ).toBe(true);
      }
    }
  });
});

describe('CI build job cache steps', () => {
  const ci = readWorkflow('ci.yml');
  const lines = jobLines(ci, 'build');
  const blocks = steps(lines);
  const indexOf = (needle: string): number => blocks.findIndex((block) => block.includes(needle));

  it('starts with the workflow name the deploy waits for', () => {
    expect(ci.startsWith('name: CI\n')).toBe(true);
  });

  it('restores the cache once, before the build', () => {
    const restores = blocks.filter((block) => block.includes('uses: actions/cache/restore@'));
    expect(restores).toHaveLength(1);
    expect(restores[0]).toContain('id: next-cache');
    expect(restores[0]).toContain('path: .next/cache');
    expect(indexOf('actions/cache/restore@')).toBeLessThan(indexOf('npm run verify:build'));
  });

  it('saves the cache once, after the build, under the restore key', () => {
    const saves = blocks.filter((block) => block.includes('uses: actions/cache/save@'));
    expect(saves).toHaveLength(1);
    expect(saves[0]).toContain('key: ${{ steps.next-cache.outputs.cache-primary-key }}');
    expect(saves[0]).toContain('path: .next/cache');
    expect(indexOf('actions/cache/save@')).toBeGreaterThan(indexOf('npm run verify:build'));
  });
});

describe('deploy workflow', () => {
  const text = readWorkflow('deploy.yml');
  const job = (name: string): string => jobLines(text, name).join('\n');

  it('runs after CI on main, or on demand, and on nothing else', () => {
    const on = triggers(text);
    expect(on).toBe(
      [
        '  workflow_run:',
        '    workflows: [CI]',
        '    types: [completed]',
        '    branches: [main]',
        '  workflow_dispatch:',
      ].join('\n'),
    );
  });

  it('grants nothing at the top and pages access only to the deploy job', () => {
    expect(text).toMatch(/^permissions: \{\}$/m);
    expect(job('check')).toMatch(/permissions:\n {6}actions: read\n/);
    expect(job('check')).not.toMatch(/write/);
    expect(text.match(/actions: read/g)).toHaveLength(1);
    expect(job('build')).toMatch(/permissions:\n {6}contents: read\n/);
    expect(job('build')).not.toMatch(/pages: write|id-token: write/);
    expect(job('deploy')).toMatch(/permissions:\n {6}pages: write\n {6}id-token: write\n/);
    expect(text.match(/pages: write/g)).toHaveLength(1);
    expect(text.match(/id-token: write/g)).toHaveLength(1);
  });

  it('deploys only successful pushes to main of this repository, or a dispatch on main', () => {
    const check = job('check');
    const condition = /^ {4}if: >-\n((?: {6}.*\n)+)/m.exec(`${check}\n`)?.[1] ?? '';
    const normalised = condition
      .trim()
      .split('\n')
      .map((l) => l.trim())
      .join(' ')
      .replace(/\s+/g, ' ');
    expect(normalised).toBe(
      "(github.event_name == 'workflow_run' " +
        "&& github.event.workflow_run.conclusion == 'success' " +
        "&& github.event.workflow_run.event == 'push' " +
        "&& github.event.workflow_run.head_branch == 'main' " +
        '&& github.event.workflow_run.head_repository.full_name == github.repository) ' +
        "|| (github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main')",
    );
  });

  it('deploys the current head of main only when CI succeeded for that commit', () => {
    const check = job('check');
    expect(check).toContain('set -euo pipefail');
    expect(check).toContain('git ls-remote "https://github.com/$REPO" refs/heads/main');
    expect(check).toContain('[0-9a-f]{40}');
    expect(check).toContain('GH_TOKEN: ${{ github.token }}');
    expect(check).toContain(
      'gh run list --repo "$REPO" --workflow ci.yml --commit "$main_sha" --event push --status success',
    );
    expect(check).toContain('echo "sha=$main_sha" >> "$GITHUB_OUTPUT"');
    expect(check).toContain('deploy=true');
    expect(check).toContain('deploy=false');
    expect(check).not.toMatch(/workflow_run\.head_sha/);
    const runLines = check.split('\n').filter((line) => !/^\s+(sha|deploy):/.test(line));
    expect(runLines.join('\n').split('run: |')[1] ?? '').not.toContain('${{');
  });

  it('builds the checked commit with the export check and uploads out/', () => {
    const build = job('build');
    expect(build).toContain('needs: check');
    expect(build).toContain("if: needs.check.outputs.deploy == 'true'");
    expect(build).toContain('ref: ${{ needs.check.outputs.sha }}');
    expect(build).toContain('persist-credentials: false');
    expect(build).toContain('run: npm run verify:build');
    expect(build).toMatch(/uses: actions\/upload-pages-artifact@[^\n]*\n\s+with:\n\s+path: out\/$/);
  });

  it('deploys to the github-pages environment and checks the served page', () => {
    const deploy = job('deploy');
    expect(deploy).toContain('needs: build');
    expect(deploy).toContain('name: github-pages');
    expect(deploy).toContain('uses: actions/deploy-pages@');
    expect(deploy).toContain('*/care_sync/)');
    expect(deploy).toContain('needs.build.outputs.index-sha256');
    expect(deploy).toContain('sha256sum');
    expect(deploy).toContain('--max-time 20 --connect-timeout 10');
    expect(deploy).not.toContain('|| true');
  });

  it('never cancels a running deploy', () => {
    expect(text).toMatch(/^concurrency:\n {2}group: pages\n {2}cancel-in-progress: false$/m);
  });

  it('has no cache step', () => {
    expect(text).not.toContain('actions/cache');
  });
});
