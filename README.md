# Machiavelli

Portfolio intelligence for builders.

> `gstack` makes you fast on a project. `Machiavelli` helps you decide which project deserves your next hour.

Machiavelli is an open-source CLI for builders who manage many repositories at once. It creates a dedicated decision repo, scans your portfolio, ranks where your attention should go next, proposes next tasks with evidence, and publishes a static dashboard you can inspect or share.

## Why This Exists

AI coding tools made execution cheap.

The new bottleneck is attention.

If you maintain 10, 20, or 50 repositories, the hardest question is no longer "can I build this?" It is "what should I work on next, and why?"

Most people answer that question with memory, recency bias, or whatever feels exciting in the moment. Machiavelli exists to replace that with a visible, reviewable decision loop.

## What It Does

- Creates a dedicated decision repo for your portfolio
- Scans local repositories and extracts structured signals
- Computes ranked recommendations for where to focus next
- Proposes next tasks with visible evidence
- Requires explicit approval before any task becomes actionable
- Publishes a static GitHub Pages dashboard with timeline-friendly snapshots

Core loop:

```text
init -> scan -> decide -> approve -> build
```

## Product Shape

Machiavelli is not a project manager.

It does not replace GitHub Issues, Linear, or Jira.

It is a portfolio operating layer for solo builders and small builder-led teams who need a trustworthy answer to:

```text
What should I work on next?
```

## Status

This repository is in the specification and design phase.

The core product direction is locked in, but implementation is still ahead:

- Decision repo as source of truth
- Three-layer data model:
  - observed state
  - derived recommendations
  - approved actions
- Task proposals as first-class records
- Immutable snapshots plus current pointers
- Hard boundary between core functionality and optional integrations

The initial project scaffold is now in place:

- Bun + TypeScript workspace
- CLI entrypoint
- core command registry
- baseline contracts for commands and proposal evidence
- smoke tests for the command surface

## Documentation

- Product spec: [`SPEC.md`](./SPEC.md)
- Roadmap: [`docs/roadmap.md`](./docs/roadmap.md)
- Architecture: [`docs/architecture.md`](./docs/architecture.md)
- Data model: [`docs/data-model.md`](./docs/data-model.md)
- System design: [`docs/system-design.md`](./docs/system-design.md)
- Contributing guide: [`CONTRIBUTING.md`](./CONTRIBUTING.md)

## Principles

- Trust over magic
- Evidence over vibes
- Approval before action
- Boring by default
- Useful without integrations

## Planned Commands

```bash
npx machiavelli init
npx machiavelli scan
npx machiavelli decide
npx machiavelli approve
npx machiavelli build
```

Current local dev command:

```bash
bun run src/cli.ts --help
```

## Planned Integrations

These are intentionally secondary to the core product loop:

- GitHub Issues sync for approved tasks
- GitHub Actions for scheduled scans and Pages publishing
- Optional hooks for Claude, Codex, or gstack-style execution flows

## Open Source

Machiavelli is intended to be a polished OSS project from day one:

- English-first public docs
- Clear architecture and data model
- Explicit contribution path
- MIT license
- No hidden product dependence on proprietary integrations

## License

[MIT](./LICENSE)
