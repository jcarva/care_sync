# Third-party notices

This file credits the third-party material the project uses. Dependency licences are checked on every change by `npm run verify:licences` against `licence-policy.json`.

## Assets

Fonts, icons, images and map data. None yet. Each asset added later gets an entry here with its name, source, licence and credit line.

## Software in the site

The table lists the direct runtime dependencies. The transitive packages they bundle (for example `scheduler`, `@swc/helpers`, `styled-jsx`, `client-only` and `tslib`) are covered by the licence check and use MIT, Apache-2.0 or 0BSD. Full licence texts ship with each package.

| Package     | Licence | Copyright                                          |
| ----------- | ------- | -------------------------------------------------- |
| `next`      | MIT     | Copyright (c) 2025 Vercel, Inc.                    |
| `react`     | MIT     | Copyright (c) Meta Platforms, Inc. and affiliates. |
| `react-dom` | MIT     | Copyright (c) Meta Platforms, Inc. and affiliates. |

## Data used at build time

| Package        | Licence   | Credit                                                                                                                                                                       |
| -------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `caniuse-lite` | CC-BY-4.0 | Data from caniuse.com by Alexis Deveria, licensed CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), packaged by Ben Briggs as caniuse-lite. Not shipped in the site. |
