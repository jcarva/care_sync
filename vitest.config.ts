import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import budgets from './budgets.json' with { type: 'json' };

const { glob, ...domain } = budgets.coverage.domain;

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.mjs', 'tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}', 'scripts/lib/**/*.mjs'],
      exclude: ['**/*.test.*', 'src/domain/testing/**'],
      reporter: ['text', 'json-summary', 'html'],
      thresholds: { ...budgets.coverage.global, [glob]: domain },
    },
  },
});
