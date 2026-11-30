import path from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const eslint = new ESLint();

async function lint(code: string, filePath: string) {
  const [result] = await eslint.lintText(code, { filePath });
  return result?.messages ?? [];
}

const IMPORT_RULE = 'domain/allowed-imports';
const SYNTAX_RULE = 'no-restricted-syntax';

describe('domain import allowlist', () => {
  const failing: [string, string, string][] = [
    ['a package', 'src/domain/a.ts', "import React from 'react';\nexport const a = React;\n"],
    [
      'a path outside the domain',
      'src/domain/a.ts',
      "import { x } from '../app/page';\nexport const a = x;\n",
    ],
    [
      'a sibling folder sharing the prefix',
      'src/domain/sub/a.ts',
      "import { y } from '../../domain-extra/y';\nexport const a = y;\n",
    ],
    ['the alias', 'src/domain/a.ts', "import { z } from '@/app/page';\nexport const a = z;\n"],
    ['a Node built-in', 'src/domain/a.ts', "import fs from 'node:fs';\nexport const a = fs;\n"],
    ['a re-export of a package', 'src/domain/a.ts', "export * from 'next/link';\n"],
    [
      'a dynamic import of a package',
      'src/domain/a.ts',
      "export const a = async () => await import('styled-components');\n",
    ],
    [
      'a non-literal dynamic import',
      'src/domain/a.ts',
      'export const a = (n: string) => import(n);\n',
    ],
    [
      'a type-only import of a package',
      'src/domain/a.ts',
      "import type { T } from 'react';\nexport type A = T;\n",
    ],
    ['a require call', 'src/domain/a.ts', "const r = require('fs');\nexport const a = r;\n"],
    [
      'an import type expression',
      'src/domain/a.ts',
      "export type A = import('react').ReactNode;\n",
    ],
    [
      'an import-equals declaration',
      'src/domain/a.ts',
      "import r = require('fs');\nexport const a = r;\n",
    ],
    [
      'fast-check outside test code',
      'src/domain/a.ts',
      "import fc from 'fast-check';\nexport const a = fc;\n",
    ],
    [
      'a package in a .tsx file',
      'src/domain/a.tsx',
      "import React from 'react';\nexport const a = React;\n",
    ],
    [
      'a package in a .js file',
      'src/domain/a.js',
      "import React from 'react';\nexport const a = React;\n",
    ],
    [
      'a package other than the two test packages',
      'src/domain/a.test.ts',
      "import { http } from 'msw';\nexport const a = http;\n",
    ],
  ];

  it.each(failing)('rejects %s', async (_name, filePath, code) => {
    const ids = (await lint(code, filePath)).map((message) => message.ruleId);
    expect(ids).toContain(IMPORT_RULE);
  });

  it('does not depend on the working directory', async () => {
    const sub = new ESLint({
      cwd: path.resolve(import.meta.dirname, '../src/domain'),
    });
    const filePath = path.resolve(import.meta.dirname, '../src/domain/sub/a.ts');
    const [ok] = await sub.lintText("import { b } from './b';\nexport const a = b;\n", {
      filePath,
    });
    expect(ok?.messages.map((m) => m.ruleId)).not.toContain(IMPORT_RULE);
    const [bad] = await sub.lintText("import { x } from '../../app/page';\nexport const a = x;\n", {
      filePath,
    });
    expect(bad?.messages.map((m) => m.ruleId)).toContain(IMPORT_RULE);
  });

  const passing: [string, string, string][] = [
    [
      'relative files inside the domain',
      'src/domain/sub/a.ts',
      "import { b } from './b';\nimport { c } from '../c';\nexport const a = [b, c];\n",
    ],
    ['a relative re-export', 'src/domain/a.ts', "export * from './b';\n"],
    [
      'a relative type import',
      'src/domain/a.ts',
      "import type { T } from './t';\nexport type A = T;\n",
    ],
    [
      'fast-check and vitest in a test file',
      'src/domain/a.test.ts',
      "import fc from 'fast-check';\nimport { it } from 'vitest';\nit('x', () => fc);\n",
    ],
    [
      'fast-check in a .test.tsx file',
      'src/domain/a.test.tsx',
      "import fc from 'fast-check';\nexport const a = fc;\n",
    ],
    [
      'relative imports in a .tsx file',
      'src/domain/a.tsx',
      "import { b } from './b';\nexport const a = b;\n",
    ],
    [
      'fast-check and vitest in the testing folder',
      'src/domain/testing/arb.ts',
      "import fc from 'fast-check';\nimport { expect } from 'vitest';\nexport const a = [fc, expect];\n",
    ],
    [
      'any import outside the domain',
      'src/app/x.ts',
      "import React from 'react';\nimport { d } from '../domain';\nexport const a = [React, d];\n",
    ],
  ];

  it.each(passing)('accepts %s', async (_name, filePath, code) => {
    const ids = (await lint(code, filePath)).map((message) => message.ruleId);
    expect(ids).not.toContain(IMPORT_RULE);
  });
}, 30_000);

describe('domain clock, random and collation bans', () => {
  const banned: [string, string, string][] = [
    ['Date.now()', 'src/domain/a.ts', 'export const a = Date.now();\n'],
    ['a Date.now reference', 'src/domain/a.ts', 'export const f = Date.now;\n'],
    ['new Date()', 'src/domain/a.ts', 'export const a = new Date();\n'],
    ['new Date without parentheses', 'src/domain/a.ts', 'export const a = new Date;\n'],
    ['Date()', 'src/domain/a.ts', 'export const a = Date();\n'],
    ['Math.random()', 'src/domain/a.ts', 'export const a = Math.random();\n'],
    ["Math['random']()", 'src/domain/a.ts', "export const a = Math['random']();\n"],
    [
      'localeCompare',
      'src/domain/a.ts',
      'export const a = (ids: string[]) => ids.sort((a, b) => a.localeCompare(b));\n',
    ],
    [
      'new Date(...spread)',
      'src/domain/a.ts',
      'export const a = (x: number[]) => new Date(...x);\n',
    ],
    ['Date[`now`]()', 'src/domain/a.ts', 'export const a = Date[`now`]();\n'],
    ['Math[`random`]()', 'src/domain/a.ts', 'export const a = Math[`random`]();\n'],
    ['Date.now() in a .tsx file', 'src/domain/a.tsx', 'export const a = Date.now();\n'],
    ['Math.random() in a .mts file', 'src/domain/a.mts', 'export const a = Math.random();\n'],
    ['Date.now() in a test file', 'src/domain/a.test.ts', 'export const a = Date.now();\n'],
  ];

  it.each(banned)('rejects %s', async (_name, filePath, code) => {
    const messages = await lint(code, filePath);
    expect(messages.some((message) => message.ruleId === SYNTAX_RULE)).toBe(true);
  });

  it('gives each ban its own message', async () => {
    const text = async (code: string) =>
      (await lint(code, 'src/domain/a.ts')).find((m) => m.ruleId === SYNTAX_RULE)?.message;
    expect(await text('export const a = Math.random();\n')).toMatch(/Math\.random/);
    expect(await text('export const a = Date.now();\n')).toMatch(/Date\.now/);
    expect(await text('export const a = new Date();\n')).toMatch(/new Date\(\) returns/);
    expect(await text('export const a = Date();\n')).toMatch(/Date\(\) returns/);
    expect(await text('export const a = (x: number[]) => new Date(...x);\n')).toMatch(/\.\.\.args/);
    expect(await text('export const a = (s: string) => s.localeCompare("b");\n')).toMatch(
      /localeCompare/,
    );
  });

  const allowed: [string, string, string][] = [
    ['a fixed date', 'src/domain/a.ts', 'export const a = new Date(0).getUTCDay();\n'],
    ['Date.UTC', 'src/domain/a.ts', 'export const a = Date.UTC(2026, 0, 1);\n'],
    ['Math.floor', 'src/domain/a.ts', 'export const a = Math.floor(1.5);\n'],
    [
      'an explicit comparison',
      'src/domain/a.ts',
      'export const a = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);\n',
    ],
    ['Date.now() outside the domain', 'src/app/x.ts', 'export const a = Date.now();\n'],
  ];

  it.each(allowed)('accepts %s', async (_name, filePath, code) => {
    expect(await lint(code, filePath)).toEqual([]);
  });
}, 30_000);
