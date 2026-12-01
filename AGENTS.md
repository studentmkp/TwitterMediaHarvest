# AGENTS.md

## Project

Media Harvest — a browser extension for downloading images and videos from X (Twitter).

Architecture follows **Domain-Driven Design**: `domain/`, `applicationUseCases/`,
`infra/`, with `contentScript/` and `serviceWorker/` as extension entry points.

## Guidelines

- Keep domain logic free of infrastructure concerns
- Follow existing naming and file structure conventions
- Use `yarn` — not `npm` or `npx`
- **String constants**: when a string value is shared across files or repeated,
  define it in an `export const enum` (e.g. `UtmSource` in `src/pages/links.ts`)
  and type parameters with the enum instead of `string` or string-literal unions.
  Test expectations may still use the literal output values.

### Testing

- **TDD**: write tests before or alongside implementation
- **Multiple test cases**: use `it.each` / `test.each` (one named row per case),
  not an array of cases packed into a single test

## Agent skills

### Issue tracker

GitHub Issues on the fork `studentmkp/TwitterMediaHarvest`, via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one root `GLOSSARY.md` plus `docs/adr/`. See `docs/agents/domain.md`.
