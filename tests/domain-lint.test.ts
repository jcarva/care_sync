import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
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

const OUTSIDE = /may import only files inside src\/domain/;
const UNCHECKED = /cannot be checked/;

async function messagesOf(code: string, filePath: string, ruleId: string) {
  return (await lint(code, filePath)).filter((message) => message.ruleId === ruleId);
}

describe('domain module loads other than static imports', () => {
  const failing: [string, string, string, RegExp][] = [
    [
      'glob outside the domain',
      'src/domain/a.ts',
      "export const a = import.meta.glob('../app/*.ts');\n",
      OUTSIDE,
    ],
    [
      'globEager with a rooted pattern',
      'src/domain/a.ts',
      "export const a = import.meta.globEager('/src/app/*.ts');\n",
      OUTSIDE,
    ],
    [
      'glob with a pattern that climbs out',
      'src/domain/a.ts',
      "export const a = import.meta.glob('./**/../x.ts');\n",
      UNCHECKED,
    ],
    [
      'glob with brace expansion that climbs out',
      'src/domain/a.ts',
      "export const a = import.meta.glob('./{..,a}/x.ts');\n",
      UNCHECKED,
    ],
    [
      'glob with a variable pattern',
      'src/domain/a.ts',
      "export const a = (p: string) => import.meta.glob(['./b/*.ts', p]);\n",
      UNCHECKED,
    ],
    [
      'glob with no argument',
      'src/domain/a.ts',
      'export const a = import.meta.glob();\n',
      UNCHECKED,
    ],
    [
      'glob with a base option',
      'src/domain/a.ts',
      "export const a = import.meta.glob('./b/*.ts', { base: '../app' });\n",
      UNCHECKED,
    ],
    [
      'vi.importActual outside the domain',
      'src/domain/a.test.ts',
      "import { vi } from 'vitest';\nexport const a = vi.importActual('../app/x');\n",
      OUTSIDE,
    ],
    [
      'vi.importMock of a package',
      'src/domain/a.test.ts',
      "import { vi } from 'vitest';\nexport const a = vi.importMock('react');\n",
      OUTSIDE,
    ],
    [
      'vi.importActual with a variable',
      'src/domain/a.test.ts',
      "import { vi } from 'vitest';\nexport const a = (p: string) => vi.importActual(p);\n",
      UNCHECKED,
    ],
    [
      'vi.importMock with a template expression',
      'src/domain/a.test.ts',
      "import { vi } from 'vitest';\nexport const a = (n: string) => vi.importMock(`./${n}`);\n",
      UNCHECKED,
    ],
    [
      'vi.importActual with a bracket name',
      'src/domain/a.test.ts',
      "import { vi } from 'vitest';\nexport const a = vi['importActual']('../app/x');\n",
      OUTSIDE,
    ],
    [
      'a types reference',
      'src/domain/a.ts',
      '/// <reference types="node" />\nexport const a = 1;\n',
      OUTSIDE,
    ],
    [
      'a path reference outside the domain',
      'src/domain/a.ts',
      '/// <reference path="../app/x.d.ts" />\nexport const a = 1;\n',
      OUTSIDE,
    ],
    [
      'an absolute path reference',
      'src/domain/a.ts',
      '/// <reference path="/tmp/x.d.ts" />\nexport const a = 1;\n',
      OUTSIDE,
    ],
    [
      'a reference with another attribute first (types)',
      'src/domain/a.ts',
      '/// <reference resolution-mode="require" types="node" />\nexport const a = 1;\n',
      OUTSIDE,
    ],
    [
      'a reference tag in mixed case',
      'src/domain/a.ts',
      '/// <Reference Types="node" />\nexport const a = 1;\n',
      OUTSIDE,
    ],
    [
      'a reference with another attribute first (path)',
      'src/domain/a.ts',
      '/// <reference preserve="true" path="../app/x.d.ts" />\nexport const a = 1;\n',
      OUTSIDE,
    ],
    [
      'a glob with a brace that expands to a parent segment',
      'src/domain/a.ts',
      "export const a = import.meta.glob('./{.,x}./app/*.ts');\n",
      UNCHECKED,
    ],
    [
      'a glob with escaped dots',
      'src/domain/a.ts',
      "export const a = import.meta.glob('./\\\\.\\\\./app/*.ts');\n",
      UNCHECKED,
    ],
    [
      'an optional-chained vi.importActual',
      'src/domain/a.test.ts',
      "import { vi } from 'vitest';\nexport const a = vi?.importActual('../app/x');\n",
      OUTSIDE,
    ],
    [
      'an optional-chained import.meta.glob',
      'src/domain/a.ts',
      "export const a = import.meta?.glob('../app/*');\n",
      OUTSIDE,
    ],
    [
      'a non-literal dynamic import',
      'src/domain/a.ts',
      'export const a = (n: string) => import(n);\n',
      UNCHECKED,
    ],
    [
      'a non-literal require',
      'src/domain/a.ts',
      'export const a = (n: string) => require(n);\n',
      UNCHECKED,
    ],
  ];

  it.each(failing)('rejects %s', async (_name, filePath, code, message) => {
    const found = await messagesOf(code, filePath, IMPORT_RULE);
    expect(found.length).toBeGreaterThan(0);
    expect(found.some((m) => message.test(m.message))).toBe(true);
  });

  const passing: [string, string, string][] = [
    [
      'a glob inside the domain',
      'src/domain/a.ts',
      "export const a = import.meta.glob('./rules/*.ts');\n",
    ],
    [
      'a glob with a negated pattern',
      'src/domain/a.ts',
      "export const a = import.meta.glob(['./b/*.ts', '!./b/x.ts']);\n",
    ],
    [
      'a glob up to the domain root',
      'src/domain/sub/a.ts',
      "export const a = import.meta.glob('../*.ts');\n",
    ],
    [
      'vi.importActual and vi.importMock inside the domain',
      'src/domain/sub/a.test.ts',
      "import { vi } from 'vitest';\nexport const a = [vi.importActual('./b'), vi.importMock('../c')];\n",
    ],
    [
      'a path reference inside the domain',
      'src/domain/a.ts',
      '/// <reference path="./types.d.ts" />\nexport const a = 1;\n',
    ],
    [
      'a TypeScript-relative path reference',
      'src/domain/a.ts',
      '/// <reference path="types.d.ts" />\nexport const a = 1;\n',
    ],
    [
      'a path reference with another attribute first',
      'src/domain/a.ts',
      '/// <reference preserve="true" path="./types.d.ts" />\nexport const a = 1;\n',
    ],
    [
      'an expression-free template import',
      'src/domain/a.ts',
      'export const a = () => import(`./b`);\n',
    ],
    [
      'a glob outside the domain',
      'src/app/x.ts',
      "export const a = import.meta.glob('../app/*.ts');\n",
    ],
  ];

  it.each(passing)('accepts %s', async (_name, filePath, code) => {
    expect(await messagesOf(code, filePath, IMPORT_RULE)).toEqual([]);
  });
}, 30_000);

describe('domain bans on performance, crypto and indirect member access', () => {
  const banned: [string, string, RegExp][] = [
    ['performance.now()', 'export const a = performance.now();\n', /performance\.now/],
    ['performance[`now`]()', 'export const a = performance[`now`]();\n', /performance\.now/],
    ['crypto.randomUUID()', 'export const a = crypto.randomUUID();\n', /crypto\.randomUUID/],
    ["crypto['randomUUID']()", "export const a = crypto['randomUUID']();\n", /crypto\.randomUUID/],
    [
      'crypto.getRandomValues()',
      'export const a = crypto.getRandomValues(new Uint8Array(4));\n',
      /crypto\.getRandomValues/,
    ],
    [
      'a template-literal localeCompare',
      "export const a = (s: string) => s[`localeCompare`]('b');\n",
      /localeCompare/,
    ],
    ["Date['now']()", "export const a = Date['now']();\n", /Date\.now/],
    ['Date[`now`]()', 'export const a = Date[`now`]();\n', /Date\.now/],
    ['Date.now()', 'export const a = Date.now();\n', /Date\.now/],
  ];

  it.each(banned)('rejects %s with its own message', async (_name, code, message) => {
    const found = await messagesOf(code, 'src/domain/a.ts', SYNTAX_RULE);
    expect(found.some((m) => message.test(m.message))).toBe(true);
  });

  it('uses a distinct message for each new ban', async () => {
    const text = async (code: string) =>
      (await messagesOf(code, 'src/domain/a.ts', SYNTAX_RULE))[0]?.message;
    const texts = [
      await text('export const a = performance.now();\n'),
      await text('export const a = crypto.randomUUID();\n'),
      await text('export const a = crypto.getRandomValues(new Uint8Array(4));\n'),
      await text('export const a = Date.now();\n'),
      await text('export const a = Math.random();\n'),
      await text('export const a = new Date();\n'),
      await text('export const a = Date();\n'),
      await text('export const a = (x: number[]) => new Date(...x);\n'),
      await text('export const a = (s: string) => s.localeCompare("b");\n'),
    ];
    expect(texts.every((t) => typeof t === 'string')).toBe(true);
    expect(new Set(texts).size).toBe(texts.length);
  });

  const allowed: [string, string, string][] = [
    [
      'an injected clock',
      'src/domain/a.ts',
      'export const elapsed = (clock: { now(): number }) => clock.now();\n',
    ],
    [
      'an injected id source',
      'src/domain/a.ts',
      'export const nextId = (ids: { randomUUID(): string }) => ids.randomUUID();\n',
    ],
    [
      'performance.now() outside the domain',
      'src/app/x.ts',
      'export const a = performance.now();\n',
    ],
    [
      'Date with a variable key',
      'src/domain/a.ts',
      "export const a = (now: 'UTC') => Date[now];\n",
    ],
    [
      'Math with a variable key',
      'src/domain/a.ts',
      "export const a = (random: 'floor') => Math[random];\n",
    ],
  ];

  it.each(allowed)('accepts %s', async (_name, filePath, code) => {
    expect(await messagesOf(code, filePath, SYNTAX_RULE)).toEqual([]);
  });
}, 30_000);

describe('domain import rule configuration', () => {
  const domainFile = path.resolve(import.meta.dirname, '../src/domain/a.js');
  const withOption = async (option: unknown) => {
    const pluginUrl = pathToFileURL(
      path.resolve(import.meta.dirname, '../eslint/rules/domain-imports.mjs'),
    ).href;
    const { default: domain } = (await import(/* @vite-ignore */ pluginUrl)) as {
      default: ESLint.Plugin;
    };
    const local = new ESLint({
      overrideConfigFile: true,
      overrideConfig: [
        {
          files: ['**/*.js'],
          plugins: { domain },
          rules: { 'domain/allowed-imports': option as never },
        },
      ],
    });
    return local.lintText('export const a = 1;\n', { filePath: domainFile });
  };

  it('rejects options without root', async () => {
    await expect(withOption(['error', { packages: [] }])).rejects.toThrow(/root/);
  });

  it('rejects the rule configured without options', async () => {
    await expect(withOption('error')).rejects.toThrow(/should NOT have fewer than 1 items/i);
  });

  it('covers jsx files in the domain', async () => {
    const eslint = new ESLint({ cwd: path.resolve(import.meta.dirname, '..') });
    const config = (await eslint.calculateConfigForFile('src/domain/a.jsx')) as {
      rules?: Record<string, unknown>;
    };
    expect(config.rules?.['domain/allowed-imports']).toBeDefined();
  });

  it('rejects a relative root', async () => {
    await expect(withOption(['error', { root: 'src/domain' }])).rejects.toThrow(/absolute/);
  });

  it('accepts an absolute root', async () => {
    const root = path.resolve(import.meta.dirname, '../src/domain');
    const [result] = await withOption(['error', { root }]);
    expect(result?.messages).toEqual([]);
  });
}, 30_000);

describe('contributing note', () => {
  it('says that aliases are not detected', () => {
    const text = readFileSync(path.resolve(import.meta.dirname, '../CONTRIBUTING.md'), 'utf8');
    const section = text.split('## Domain module')[1]?.split('\n## ')[0] ?? '';
    expect(section).toContain('aliases');
    expect(section).toContain('not detected');
  });
});
