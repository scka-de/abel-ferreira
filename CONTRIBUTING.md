# Contributing

Thanks for your interest in contributing to abel-ferreira.

This project is being built as an open-source tool for builders who manage many repositories and need a better way to decide where to focus. The quality bar is high. Good contributions make the product more trustworthy, easier to understand, and easier to maintain.

## Before You Start

Read these first:

- [`README.md`](./README.md)
- [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md)
- [`SECURITY.md`](./SECURITY.md)
- [`SPEC.md`](./SPEC.md)
- [`docs/architecture.md`](./docs/architecture.md)
- [`docs/data-model.md`](./docs/data-model.md)
- [`docs/system-design.md`](./docs/system-design.md)

If you are proposing a meaningful change to behavior, data shape, or product flow, update the relevant docs in the same pull request.

## Contribution Principles

- Prefer boring, explicit designs over clever ones
- Preserve trust in the recommendation loop
- Keep facts, inference, and user decisions clearly separated
- Do not add optional integrations to the core path unless the core still works without them
- Minimize false confidence, especially in task proposals

## Good First Contributions

- Clarify documentation
- Tighten the data model
- Improve naming
- Add fixture-based tests
- Improve CLI ergonomics
- Add small, well-scoped scanner support for common repo metadata

## Changes That Need Extra Care

- Recommendation scoring logic
- Task proposal generation
- Snapshot persistence
- Any change that blurs the line between observed state and derived state
- Any automation that creates or syncs tasks without explicit approval

## Development Expectations

When implementation starts, contributors should:

- add tests alongside behavior changes
- update docs when data contracts or flows change
- keep diffs focused
- avoid unrelated refactors in feature PRs

## Pull Requests

Please include:

- a short summary of the change
- why the change is needed
- affected docs or schemas
- tests added or updated
- screenshots or CLI transcripts when UX changes

## Design Rule

If a contribution makes the dashboard richer but the decision loop less trustworthy, it is probably the wrong change.

## Code of Conduct

Follow [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md).

Be direct, respectful, and technically honest.

This project values clarity, rigor, and practical collaboration over performative consensus.
