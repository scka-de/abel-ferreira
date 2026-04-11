# System Design

## The Product Loop

abel-ferreira is designed around one operational loop:

```text
init -> scan -> decide -> task -> status -> save -> publish
```

Each stage should be usable from the CLI and understandable from the generated artifacts.

## Command Intent

### `init`

Creates the decision repo and onboarding structure.

Expected outcomes:

- repo roots can be configured
- generated folders are clearly separated
- the user understands where state will live

### `scan`

Produces observed portfolio state from configured repositories.

Expected outcomes:

- no recommendations yet
- no task creation yet
- facts only

### `decide`

Produces ranked recommendations and task proposals.

Expected outcomes:

- repos are classified into attention states before they are ranked
- top projects are ranked within a valid decision set
- each recommendation has evidence
- each proposal is inspectable

### `task`

Records explicit user decisions on proposals.

Expected outcomes:

- accepted proposals become approved actions
- dismissed and postponed proposals remain visible in history
- no external mutation happens without approval

### `status`

Shows the current decision dashboard in the terminal.

Expected outcomes:

- open decisions are visible
- pending proposals are easy to review
- recently closed work stays inspectable

### `save`

Commits and pushes state snapshots to the decision repo remote.

Expected outcomes:

- state changes can be checkpointed intentionally
- the decision repo can serve as append-only history

### `publish`

Generates a static dashboard and timeline-friendly output.

Expected outcomes:

- current portfolio state is visible
- top recommendations are clear
- historical evolution is inspectable

## Decision Repo Layout

An example layout:

```text
decision-repo/
├── abel-ferreira.config.json
├── state/
│   ├── observed/
│   ├── derived/
│   └── approved/
├── snapshots/
│   ├── observed/
│   ├── derived/
│   └── approved/
├── site/
└── docs/
```

The exact filenames may change.

The separation should not.

## State Transition View

```text
                +-----------+
                | suggested |
                +-----------+
                 |    |    |
         accept  |    |    | dismiss
                 v    |    v
            +---------+  +-----------+
            | accepted|  | dismissed |
            +---------+  +-----------+
                 |
                 |
                 v
           optional sync/hook

postpone: suggested -> postponed
aging out: suggested/postponed -> outdated
improvement: suggested/postponed -> refined
```

## Boundary Rules

### Core

Core behavior must work offline against local repositories.

### Integrations

Integrations should consume approved actions, not bypass them.

That includes:

- GitHub Issues sync
- GitHub Actions publishing
- Claude/Codex/gstack execution hooks

## Testing Strategy At The System Level

The product should be validated with small simulated fixture portfolios.

These should behave like real git repositories created during tests, not only
static JSON blobs.

Recommended fixture scenarios:

- active project with recent commits
- stale project with alerts
- project with a near deadline
- blocked strategic repo
- repo under a future focus hold
- duplicate repo names across separate roots
- proposal that becomes postponed
- proposal that becomes refined
- proposal that becomes outdated after rescan

These fixtures should support:

- scanner tests
- recommendation tests
- proposal lifecycle tests
- snapshot tests
- dashboard rendering checks

## What Not To Do

- Do not let the dashboard invent state the CLI does not have
- Do not let integrations write directly into core derived state
- Do not let proposals skip approval
- Do not store opaque prose where structure is required for testing
