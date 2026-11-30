# Contributing

## Setup

1. Use the Node version in `.nvmrc` (`nvm use`).
2. Install dependencies with `npm ci`.
3. Start the dev server with `npm run dev` and open <http://localhost:3000/care_sync/>.

## Scripts

| Script                   | What it does                                                                   |
| ------------------------ | ------------------------------------------------------------------------------ |
| `npm run verify`         | Everything CI runs: `verify:quality`, `verify:unit`, `verify:build`            |
| `npm run verify:quality` | Prettier check, ESLint (with jsx-a11y), type check                             |
| `npm run verify:unit`    | Unit tests with coverage thresholds, then the domain tests in three time zones |
| `npm run verify:build`   | Static export, then a check that the pages load under `/care_sync/`            |
| `npm run format`         | Rewrite files with Prettier                                                    |

Each CI job runs exactly one `verify:<job>` script, so a green `npm run verify` locally means green jobs in CI.

## Git hooks

Husky runs `lint-staged` before each commit (ESLint and Prettier on staged files).

- Set `HUSKY=0` to skip the hook installation (CI does this).
- If `core.hooksPath` is already set to another hook runner, `npm install` leaves it unchanged. That runner can call `.husky/pre-commit` itself.

## Domain module

`src/domain/` holds the pure scheduling logic. ESLint enforces these rules there, tests included:

- It imports only files inside `src/domain/`. No UI, framework, Node or alias (`@/`) imports.
- Test files (`*.test.*`) and `src/domain/testing/` may also import `fast-check` and `vitest`. Shared test helpers such as arbitraries go in `src/domain/testing/`, which is left out of coverage.
- No clock or random reads: no `Date.now()`, no `new Date()` without arguments or with a spread, no `Date()`, no `Math.random()`, including `["now"]`-style member access. Pass the current time in as an argument.
- No `localeCompare`: compare with explicit `<` and `>` so the order does not depend on the locale.

`npm run verify:unit` runs the coverage run, then the domain tests again under `TZ=UTC`, `TZ=Europe/Paris` and `TZ=America/Toronto` (`npm run test:tz`, which sets `DOMAIN_TZ_RUN=1` so the zone check only runs there). To cover another suite in those runs, add its folder to `test:domain`. The `TZ=` prefixes need a POSIX shell (Linux, macOS, WSL).

## Budgets

All budgets live in `budgets.json`. Coverage thresholds are read from it by `vitest.config.ts`; the other checks read it as they are added.

| Key                   | What it measures                                                                                                                                                                                                                          | Enforced                                                       |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `coverage`            | Unit test coverage (v8) over `src/**` and `scripts/lib/**`, tests excluded. Global: lines, statements, functions 80 %, branches 75 %. `domain`: 95 % / 90 % on `src/domain/**`                                                            | Global: now, by the `unit` job. Domain: now, by the `unit` job |
| `bundle`              | `firstLoadJsGzipKiB`: gzip size (level 9) of all scripts an exported page loads, at most 200 KiB per page                                                                                                                                 | Once the bundle check is added to the `build` job              |
| `lighthouse`          | Desktop preset, 3 runs per page, median run. Performance at least 0.90, accessibility 1.00, best practices at least 0.95 (blocking); SEO at least 0.90 (warning)                                                                          | Once the Lighthouse check is added to CI                       |
| `plannerResponseTime` | Time for one scheduling proposal on the seeded 6:00 scenario. Budget 500 ms with a 40 % margin, so the median of 15 timed runs (after 3 warm-up runs) must be at most 300 ms and no single run above 500 ms, on the `ubuntu-24.04` runner | Once the planner timing test is added to the `unit` job        |

To change a budget, edit `budgets.json` in a pull request and put the measured reason in the description. Never loosen a budget only to make a failing change pass. If the CI runner image changes, re-measure the planner timings.

## Commits and pull requests

- Branches: `<type>/<issue-number>-<short-slug>`.
- Commits follow Conventional Commits and reference the issue (`Refs #N`).
- Pull requests use the sections What, Why, How it was verified and Known differences, and close their issue with `Closes #N`.
