import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isValidPin, jobLines, runScript } from './workflow';

const real = 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1';

describe('policy test helper usage', () => {
  it('has both policy files import the helpers and define no copy', () => {
    for (const file of ['tests/workflow-policy.test.ts', 'tests/repo-policy.test.ts']) {
      const source = readFileSync(file, 'utf8');
      const line = /^import \{([^}]*)\} from '\.\/support\/workflow';?$/m.exec(source)?.[1] ?? '';
      expect(line, file).toMatch(/\bjobLines\b/);
      expect(line, file).toMatch(/\bisValidPin\b/);
      expect(source, file).not.toMatch(
        /function (jobLines|isValidPin)\b|const (jobLines|isValidPin)\s*=/,
      );
    }
  });
});

describe('isValidPin', () => {
  it('accepts real pins in the usual shapes', () => {
    expect(isValidPin(`- uses: ${real} # v7.0.1`)).toBe(true);
    expect(isValidPin(`- uses: actions/cache/restore@${'ab12'.repeat(10)} # v6.1.0`)).toBe(true);
    expect(isValidPin(`uses: ${real} # v7.0.1`)).toBe(true);
    expect(isValidPin(`      - uses: ${real} # v7.0.1`)).toBe(true);
  });

  it('rejects placeholders, loose refs and quoted actions', () => {
    expect(isValidPin(`- uses: actions/cache@${'0'.repeat(40)} # v6.1.0`)).toBe(false);
    expect(isValidPin(`- uses: actions/cache@${'a'.repeat(40)} # v6.1.0`)).toBe(false);
    expect(isValidPin(`- uses: ${real} # v0.4.1`)).toBe(false);
    expect(isValidPin('- uses: actions/checkout@v7')).toBe(false);
    expect(isValidPin(`- uses: '${real}' # v7.0.1`)).toBe(false);
  });
});

describe('jobLines', () => {
  const text = 'jobs:\n  one:\n    runs-on: x\n  two:\n    runs-on: y\n    steps: []\n';

  it('stops a job block at the next job', () => {
    expect(jobLines(text, 'one')).toEqual(['    runs-on: x']);
  });

  it('returns the rest of the file for the last job', () => {
    expect(jobLines(text, 'two')).toEqual(['    runs-on: y', '    steps: []', '']);
  });

  it('returns an empty list for a missing job', () => {
    expect(jobLines(text, 'three')).toEqual([]);
  });
});

describe('runScript', () => {
  const step = (body: string[]): string => ['      - id: x', '        run: |', ...body].join('\n');

  it('stops at the first line indented less than the script body', () => {
    const text = step([
      '          echo one',
      '          echo two',
      '        shell: bash',
      '        env:',
    ]);
    expect(runScript(text)).toBe('echo one\necho two');
  });

  it('keeps blank lines inside the script', () => {
    const text = step(['          echo one', '', '          echo two', '        shell: bash']);
    expect(runScript(text)).toBe('echo one\n\necho two');
  });

  it('returns the whole body at the end of the step', () => {
    expect(
      runScript(step(['          if true; then', '            echo hi', '          fi'])),
    ).toBe('if true; then\n  echo hi\nfi');
  });
});
