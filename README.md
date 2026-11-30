# CareSync

**An emergency shift-recovery console for home-care coordinators.**

When a caregiver calls in sick at 6:00 AM, several visits, some of them urgent, are suddenly uncovered. CareSync helps the coordinator recover the schedule quickly and safely:

- **Triage board:** at-risk and unassigned visits next to an hourly timeline of every caregiver.
- **Transparent matching:** replacement caregivers ranked by hard requirements (credentials, availability, language) and weighted factors (continuity of care, travel time, workload), with the reason behind every score.
- **Recovery plans:** proposed multi-step reassignments shown as a diff that the coordinator approves or rejects step by step.
- **Concurrent coordination:** safe handling of changes made by another coordinator at the same time.

The scoring and planning are **rule-based and deterministic**: every recommendation can be explained, and a person always makes the final call.

> **Status:** early development.
> **Showcase project.** CareSync is a portfolio project, not a commercial product. **All data is synthetic**: no real people, clients or health information.

## Live app

The app is at <https://jcarva.github.io/care_sync/>. It is deployed from `main` after CI passes, and can be redeployed from the Actions tab ("Deploy", then "Run workflow").

## Planned stack

Next.js (static export) · React · TypeScript · styled-components, CSS Modules and Sass with design tokens · Storybook · Mock Service Worker against an OpenAPI contract · English and French.

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, scripts and budgets. Run `npm run verify` before opening a pull request.

## License

[MIT](LICENSE)
