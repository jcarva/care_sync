import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { isValidPin, jobLines, runScript } from './support/workflow';

const dir = '.github/workflows';
const workflowFiles = (): string[] => readdirSync(dir).filter((name) => name.endsWith('.yml'));
const readWorkflow = (name: string): string => readFileSync(`${dir}/${name}`, 'utf8');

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

describe('CI e2e job', () => {
  const ci = readWorkflow('ci.yml');
  const lines = jobLines(ci, 'e2e');
  const blocks = steps(lines);
  const indexOf = (needle: string): number => blocks.findIndex((block) => block.includes(needle));
  const runs = blocks
    .filter((block) => block.startsWith('      - run: '))
    .map((block) => block.replace('      - run: ', ''));

  it('runs after build with a timeout', () => {
    expect(lines).toContain('    needs: build');
    expect(lines.some((line) => /^ {4}timeout-minutes: \d+$/.test(line))).toBe(true);
  });

  it('tests the site artifact of the same run instead of building', () => {
    const download = blocks.find((block) => block.includes('uses: actions/download-artifact@'));
    expect(download).toContain('name: site');
    expect(download).toContain('path: out/');
    expect(download).not.toContain('run-id');
    const upload = steps(jobLines(ci, 'build')).find((block) =>
      block.includes('uses: actions/upload-artifact@'),
    );
    expect(upload).toContain('name: site');
    expect(upload).toContain('path: out/');
    expect(lines.join('\n')).not.toMatch(/npm run build|verify:build/);
  });

  it('downloads, restores the browser cache, installs browsers, then runs the suite', () => {
    const order = [
      'actions/download-artifact@',
      'actions/cache/restore@',
      'npm run e2e:browsers',
      'npm run verify:e2e',
    ].map(indexOf);
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('saves the browser cache once, under the restore key', () => {
    const saves = blocks.filter((block) => block.includes('uses: actions/cache/save@'));
    expect(saves).toHaveLength(1);
    expect(saves[0]).toContain('key: ${{ steps.browsers.outputs.cache-primary-key }}');
    expect(saves[0]).toContain('path: ~/.cache/ms-playwright');
    expect(indexOf('actions/cache/save@')).toBeGreaterThan(indexOf('npm run e2e:browsers'));
  });

  it('uploads the failure report under a name that is unique per attempt', () => {
    const upload = blocks.find((block) => block.includes('uses: actions/upload-artifact@'));
    expect(upload).toContain('name: playwright-report-${{ github.run_attempt }}');
  });

  it('runs no test command other than verify:e2e', () => {
    expect(runs.filter((run) => /^npm (run )?(test|verify)/.test(run))).toEqual([
      'npm run verify:e2e',
    ]);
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
      'gh run list --repo "$REPO" --workflow ci.yml --commit "$main_sha" --event push --json status,conclusion',
    );
    expect(check).not.toContain('--status success');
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

/** Returns the dedented `run: |` script of the step with the given id in a job. */
function stepScript(job: string, id: string): string {
  const block = steps(jobLines(deployText(), job)).find((b) => b.includes(`id: ${id}`));
  if (block === undefined) throw new Error(`step not found: ${id}`);
  return runScript(block);
}
function deployText(): string {
  return readWorkflow('deploy.yml');
}

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const tempDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'workflow-policy-'));
  tempDirs.push(dir);
  return dir;
};

describe('deploy check step', () => {
  const script = stepScript('check', 'head');
  const sha = '55cc8345863c7cc4c66a329aec7e433d2d1c52a9';
  const repo = 'example/care_sync';

  function run(event: string, ghLines: string[], gitOutput = `${sha}\trefs/heads/main`) {
    const dir = tempDir();
    const bin = join(dir, 'bin');
    mkdirSync(bin);
    const stub = (name: string, body: string): void => {
      writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
      chmodSync(join(bin, name), 0o755);
    };
    stub('git', `printf '%s\\n' '${gitOutput}'`);
    const lines = ghLines.map((line) => `${line}\n`).join('');
    writeFileSync(join(dir, 'gh-output'), lines);
    stub('gh', `printf '%s\\n' "$@" > '${join(dir, 'gh-argv')}'\ncat '${join(dir, 'gh-output')}'`);
    const output = join(dir, 'github-output');
    writeFileSync(output, '');
    const result = spawnSync('bash', ['-c', script], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        REPO: repo,
        GH_TOKEN: 'unused',
        GITHUB_EVENT_NAME: event,
        GITHUB_OUTPUT: output,
      },
    });
    return {
      status: result.status,
      stdout: result.stdout.split('\n').filter(Boolean),
      outputs: readFileSync(output, 'utf8'),
      argv: existsSync(join(dir, 'gh-argv'))
        ? readFileSync(join(dir, 'gh-argv'), 'utf8').split('\n').slice(0, -1)
        : [],
    };
  }

  const failedMessage = `::error::Nothing deployed: CI did not succeed for ${sha}. Pages keeps the last deployed commit.`;
  const pendingMessage = `::error::Nothing deployed: CI has not finished for ${sha} yet. When it passes, its own completion deploys it.`;
  const notice = `::notice::CI has not succeeded for ${sha} yet; its own completion deploys it.`;

  it('fails a manual run when the head CI run failed', () => {
    const result = run('workflow_dispatch', ['completed/failure']);
    expect(result.status).toBe(1);
    expect(result.stdout).toEqual([failedMessage]);
    expect(result.outputs).toBe(`sha=${sha}\ndeploy=false\n`);
  });

  it('fails a manual run when the head CI run is unfinished', () => {
    const result = run('workflow_dispatch', ['in_progress/']);
    expect(result.status).toBe(1);
    expect(result.stdout).toEqual([pendingMessage]);
    expect(result.outputs).toBe(`sha=${sha}\ndeploy=false\n`);
  });

  const noRunMessage = `::error::Nothing deployed: no CI run found for ${sha}. Pages keeps the last deployed commit until a CI run on main succeeds.`;
  const noRunNotice = `::notice::No CI run found for ${sha}; nothing deployed. Pages keeps the last deployed commit until a CI run on main succeeds.`;

  it('fails a manual run with a no-run message when the head has no CI run', () => {
    const result = run('workflow_dispatch', []);
    expect(result.status).toBe(1);
    expect(result.stdout).toEqual([noRunMessage]);
    expect(result.outputs).toBe(`sha=${sha}\ndeploy=false\n`);
  });

  it('gives a no-run notice for a push-triggered run when the head has no CI run', () => {
    const result = run('workflow_run', []);
    expect(result.status).toBe(0);
    expect(result.stdout).toEqual([noRunNotice]);
    expect(result.outputs).toBe(`sha=${sha}\ndeploy=false\n`);
  });

  it.each([
    ['completed/failure', 'in_progress/'],
    ['in_progress/', 'completed/failure'],
  ])(
    'fails a manual run as pending when one run failed and another is unfinished (%s, %s)',
    (...lines) => {
      const result = run('workflow_dispatch', lines);
      expect(result.status).toBe(1);
      expect(result.stdout).toEqual([pendingMessage]);
      expect(result.outputs).toBe(`sha=${sha}\ndeploy=false\n`);
    },
  );

  it('deploys a manual run when any push CI run for the head succeeded', () => {
    const result = run('workflow_dispatch', ['completed/failure', 'completed/success']);
    expect(result.status).toBe(0);
    expect(result.stdout).toEqual([]);
    expect(result.outputs).toBe(`sha=${sha}\ndeploy=true\n`);
  });

  it('keeps the notice for a push-triggered run after a failure', () => {
    const result = run('workflow_run', ['completed/failure']);
    expect(result.status).toBe(0);
    expect(result.stdout).toEqual([notice]);
    expect(result.outputs).toBe(`sha=${sha}\ndeploy=false\n`);
  });

  it('keeps the notice for a push-triggered run while CI is queued', () => {
    const result = run('workflow_run', ['queued/']);
    expect(result.status).toBe(0);
    expect(result.stdout).toEqual([notice]);
  });

  it('stops when the head of main cannot be read', () => {
    const result = run('workflow_dispatch', ['completed/success'], 'garbage');
    expect(result.status).toBe(1);
    expect(result.stdout).toEqual(["::error::Could not read the head of main: 'garbage'"]);
    expect(result.outputs).not.toContain('deploy=');
  });

  it('looks up every push CI run of the head commit', () => {
    const result = run('workflow_dispatch', ['completed/success']);
    expect(result.argv).toEqual([
      'run',
      'list',
      '--repo',
      repo,
      '--workflow',
      'ci.yml',
      '--commit',
      sha,
      '--event',
      'push',
      '--json',
      'status,conclusion',
      '-q',
      '.[] | "\\(.status)/\\(.conclusion)"',
    ]);
  });
});

describe('deploy digest step', () => {
  const script = stepScript('build', 'digest');

  function run(withIndex: boolean) {
    const dir = tempDir();
    if (withIndex) {
      mkdirSync(join(dir, 'out'));
      writeFileSync(join(dir, 'out', 'index.html'), 'x');
    }
    const output = join(dir, 'github-output');
    writeFileSync(output, '');
    const result = spawnSync('bash', ['-c', script], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, GITHUB_OUTPUT: output },
    });
    return {
      status: result.status,
      stdout: result.stdout.split('\n').filter(Boolean),
      outputs: readFileSync(output, 'utf8'),
    };
  }

  it('sets pipefail and checks for out/index.html before hashing and uploading', () => {
    const lines = script.split('\n');
    expect(lines[0]).toBe('set -euo pipefail');
    const check = script.indexOf('[ ! -f out/index.html ]');
    expect(check).toBeGreaterThan(-1);
    expect(check).toBeLessThan(script.indexOf('sha256sum'));
    const blocks = steps(jobLines(deployText(), 'build'));
    const digestAt = blocks.findIndex((b) => b.includes('id: digest'));
    const uploadAt = blocks.findIndex((b) => b.includes('uses: actions/upload-pages-artifact@'));
    expect(digestAt).toBeGreaterThan(-1);
    expect(digestAt).toBeLessThan(uploadAt);
  });

  it('fails without out/index.html and writes no output', () => {
    const result = run(false);
    expect(result.status).toBe(1);
    expect(result.stdout).toEqual(['::error::out/index.html is missing; nothing to upload.']);
    expect(result.outputs).toBe('');
  });

  it('writes the SHA-256 of out/index.html', () => {
    const result = run(true);
    expect(result.status).toBe(0);
    expect(result.outputs).toBe(
      'sha256=2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881\n',
    );
  });
});
