# Contributing

## Setup

1. Use the Node version in `.nvmrc` (`nvm use`).
2. Install dependencies with `npm ci`.
3. Start the dev server with `npm run dev` and open <http://localhost:3000/care_sync/>.

## Scripts

| Script                   | What it does                                                                                         |
| ------------------------ | ---------------------------------------------------------------------------------------------------- |
| `npm run verify`         | Everything CI runs: `verify:quality`, `verify:unit`, `verify:build`, `verify:e2e`, `verify:licences` |
| `npm run verify:quality` | Prettier check, ESLint (with jsx-a11y), type check                                                   |
| `npm run verify:unit`    | Unit tests with coverage thresholds, then the domain tests in three time zones                       |
| `npm run verify:build`   | Static export, then a check that the pages load under `/care_sync/`                                  |
| `npm run verify:e2e`     | Playwright tests (Chromium, Firefox, WebKit) against the built `out/`, with axe checks               |
| `npm run e2e:browsers`   | Installs the Playwright browsers and system packages (may ask for `sudo`)                            |
| `npm run serve:export`   | Serves `out/` at <http://127.0.0.1:4173/care_sync/> for a manual look                                |
| `npm run format`         | Rewrite files with Prettier                                                                          |

Each CI job runs exactly one `verify:<job>` script, so a green `npm run verify` locally means green jobs in CI.

## End-to-end tests

- Run `npm run e2e:browsers` once per Playwright version. The browsers are shared by all checkouts in `~/.cache/ms-playwright`.
- `npm run verify:e2e` tests the built site, so run `npm run verify:build` first. `npm run verify` does both in order.
- Add each new page to `e2e/support/pages.ts`. A test fails when the export holds an HTML page that is not listed.
- Open pages with `visit()` from `e2e/support/visit.ts`, never `page.goto`. It pins `?date=` to a fixed day, and the config pins the browser time zone.
- axe runs on every listed page with its default rules and none disabled. Fix the page rather than silencing a rule.

## Git hooks

Husky runs `lint-staged` before each commit (ESLint and Prettier on staged files).

- Set `HUSKY=0` to skip the hook installation (CI does this).
- If `core.hooksPath` is already set to another hook runner, `npm install` leaves it unchanged. That runner can call `.husky/pre-commit` itself.

## Domain module

`src/domain/` holds the pure scheduling logic. Lint matches the code as written, so aliases (`const D = Date; D.now()`), destructuring (`const { now } = Date`), access through `globalThis` or `window`, namespace or indirect calls (`v.vi.importActual`, `(0, vi.importActual)()`, `.call`), what a `vi.mock` factory returns and `new URL(…, import.meta.url)` are not detected, and review covers those. ESLint enforces these rules there, tests included:

- It imports only files inside `src/domain/`. No UI, framework, Node or alias (`@/`) imports. This covers static and dynamic imports, `import.meta.glob`, `vi.importActual` / `vi.importMock`, `vi.mock` / `vi.doMock` / `vi.unmock` / `vi.doUnmock` and `/// <reference types|path>`. A module path that is not a fixed string is rejected. An `import.meta.glob` pattern with braces (`{}`) or backslashes, or a `base` option, is rejected even when fixed.
- Test files (`*.test.*`) and `src/domain/testing/` may also import `fast-check` and `vitest`. Shared test helpers such as arbitraries go in `src/domain/testing/`, which is left out of coverage. Production domain files may not import `src/domain/testing/` or `*.test.*` files, including through an `import.meta.glob` pattern that could reach them (any wildcard in the last path segment), even a negated one.
- No clock or random reads: no `Date.now()`, no `new Date()` without arguments or with a spread, no `Date()`, no `Math.random()`, no `performance.now()`, no `crypto.randomUUID()`, no `crypto.getRandomValues()`, in direct, bracket (`["now"]`) or template-literal access. Pass time, ids and random values in as arguments.
- No `localeCompare` in direct, bracket or template-literal access: compare with explicit `<` and `>` so the order does not depend on the locale.

Domain conventions:

- Declare every code once, as a `const` array in `src/domain/codes.ts`; the array order is the output order and the type is derived from it.
- Compare ids only with `compareIds` (UTF-16 code units, ascending), never with `localeCompare`.
- Other domain functions may assume input that passed `validateSchedule`.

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

## Dependencies and licences

- **Licence policy.** `npm run verify:licences` (the `licences` CI job) reads `package-lock.json` and fails when a package's licence is not allowed. `licence-policy.json` lists the allowed licences (MIT, Apache-2.0, ISC, BSD-2-Clause, BSD-3-Clause, 0BSD, BlueOak-1.0.0, CC0-1.0, Python-2.0), the licences allowed only for development packages (MPL-2.0), and named exceptions. An exception names exact packages and gives a reason, and it fails once its package is gone or its licence changes. To change the policy, edit `licence-policy.json` in a pull request and explain why.
- **Notices.** `THIRD_PARTY_NOTICES.md` credits third-party material. Add an entry for any font, icon, image or data that needs credit, and for any new package in `dependencies`.
- **Dependabot** checks npm and GitHub Actions weekly, groups minor and patch updates, and waits 14 days after a release before proposing it (security updates are not delayed). Major updates come as separate pull requests.
- **Pinned minimatch.** `package.json` overrides `minimatch` to 11.0.8 under `@typescript-eslint/typescript-estree` because of advisory GHSA-g3hv-75wg-m249 (denial of service in minimatch 7.0.0 to 11.0.0). Remove the override once `typescript-eslint` 8.73.0 or later is installed.
- **CodeQL** scans JavaScript and TypeScript on pull requests, on pushes to `main` and weekly. Keep code scanning "default setup" off, because this workflow uploads the results.

## Commits and pull requests

- Branches: `<type>/<issue-number>-<short-slug>`.
- Commits follow Conventional Commits and reference the issue (`Refs #N`).
- Pull requests use the sections What, Why, How it was verified and Known differences, and close their issue with `Closes #N`.
