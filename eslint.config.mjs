import path from 'node:path';
import { defineConfig, globalIgnores } from 'eslint/config';
import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import domain from './eslint/rules/domain-imports.mjs';
import prettier from 'eslint-config-prettier/flat';

const EXT = '{ts,tsx,mts,cts,js,jsx,mjs,cjs}';
const domainRoot = path.resolve(import.meta.dirname, 'src/domain');

export default defineConfig([
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    files: ['**/*.{jsx,tsx}'],
    rules: jsxA11y.flatConfigs.strict.rules,
  },
  {
    files: [`src/domain/**/*.${EXT}`],
    plugins: { domain },
    rules: {
      'domain/allowed-imports': [
        'error',
        {
          root: domainRoot,
          packages: [],
          testOnly: [path.join(domainRoot, 'testing')],
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "MemberExpression[object.name='Date']:matches([computed=false][property.name='now'], [property.value='now'], [property.quasis.0.value.cooked='now'])",
          message:
            'Domain code must not read the clock: Date.now is not allowed, take the current time as an input.',
        },
        {
          selector: "NewExpression[callee.name='Date'][arguments.length=0]",
          message: 'Domain code must not read the clock: new Date() returns the current time.',
        },
        {
          selector: "NewExpression[callee.name='Date'] > SpreadElement.arguments",
          message:
            'Domain code must not read the clock: new Date(...args) may be empty and return the current time.',
        },
        {
          selector: "CallExpression[callee.name='Date']",
          message: 'Domain code must not read the clock: Date() returns the current time.',
        },
        {
          selector:
            "MemberExpression[object.name='Math']:matches([computed=false][property.name='random'], [property.value='random'], [property.quasis.0.value.cooked='random'])",
          message: 'Domain code must be deterministic: Math.random is not allowed.',
        },
        {
          selector:
            "MemberExpression[object.name='performance']:matches([computed=false][property.name='now'], [property.value='now'], [property.quasis.0.value.cooked='now'])",
          message:
            'Domain code must not read the clock: performance.now is not allowed, take the current time as an input.',
        },
        {
          selector:
            "MemberExpression[object.name='crypto']:matches([computed=false][property.name='randomUUID'], [property.value='randomUUID'], [property.quasis.0.value.cooked='randomUUID'])",
          message:
            'Domain code must be deterministic: crypto.randomUUID is not allowed, take ids as an input.',
        },
        {
          selector:
            "MemberExpression[object.name='crypto']:matches([computed=false][property.name='getRandomValues'], [property.value='getRandomValues'], [property.quasis.0.value.cooked='getRandomValues'])",
          message:
            'Domain code must be deterministic: crypto.getRandomValues is not allowed, take random values as an input.',
        },
        {
          selector:
            "MemberExpression:matches([computed=false][property.name='localeCompare'], [property.value='localeCompare'], [property.quasis.0.value.cooked='localeCompare'])",
          message:
            'localeCompare depends on the runtime locale: compare with explicit < and > instead.',
        },
      ],
    },
  },
  {
    files: [`src/domain/**/*.test.${EXT}`, `src/domain/testing/**/*.${EXT}`],
    plugins: { domain },
    rules: {
      'domain/allowed-imports': ['error', { root: domainRoot, packages: ['fast-check', 'vitest'] }],
    },
  },
  prettier,
  globalIgnores(['.next/**', 'out/**', 'coverage/**', 'next-env.d.ts']),
]);
