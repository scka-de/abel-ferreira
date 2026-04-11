# Architecture

## Goal

abel-ferreira is a local-first decision system for multi-repository builders.

Its architecture is designed around one constraint:

The core product must remain useful with zero external integrations enabled.

## System Boundary

Core system:

- decision repo initialization
- local repository scanning
- recommendation scoring
- task proposal generation
- approval flow
- immutable snapshots
- static dashboard generation

Optional integrations:

- GitHub Issues sync
- GitHub Actions automation
- Claude/Codex/gstack-style execution hooks

If every integration is disabled, the product should still deliver value.

## Source Of Truth

The **decision repo** is the source of truth.

Source repositories are observed inputs.
GitHub and agent systems are optional outputs.

This prevents the product from splitting state across multiple systems that can drift out of sync.

## Top-Level Flow

```text
                source repos
                     |
                     v
            +------------------+
            |  observed state  |
            +------------------+
                     |
                     v
         +--------------------------+
         | derived recommendations  |
         +--------------------------+
                     |
                     v
            +------------------+
            | approved actions |
            +------------------+
                     |
          +----------+----------+
          |                     |
          v                     v
   static dashboard      optional integrations
```

## Core Loop

```text
init -> scan -> decide -> task -> status -> save -> publish
```

### `init`

Creates the decision repo and lays down a clear separation between:

- user-authored configuration
- generated state
- snapshots
- published site

### `scan`

Reads configured repository roots and produces observed facts only.

No inferred recommendations belong here.

### `decide`

Consumes observed state and produces:

- attention-state classification
- ranked project recommendations
- task proposals
- structured evidence

The target behavior of this stage is documented in [`docs/decide.md`](./decide.md).

### `task`

Lets the user accept, dismiss, postpone, or otherwise update task proposals.

Approval is explicit.
Nothing becomes actionable automatically.

### `status`

Shows the current open decisions, pending proposals, and recently closed work.

### `save`

Commits and pushes current state and snapshots to the decision repo remote.

### `publish`

Generates a static dashboard from current pointers and historical snapshots.

## Component Breakdown

```text
+-------------------+
| CLI entrypoints   |
+-------------------+
          |
          +--> init
          +--> scan
          +--> decide
          +--> task
          +--> status
          +--> save
          +--> publish
                    |
                    v
      +----------------------------+
      | decision repo state layer  |
      +----------------------------+
          | observed
          | derived
          | approved
          | snapshots
          v
      +----------------------------+
      | site generation layer      |
      +----------------------------+
                    |
                    v
      +----------------------------+
      | static HTML output         |
      +----------------------------+
```

## Design Rules

- Keep observed facts separate from inferred output
- Keep inferred output separate from human approval
- Prefer append-only history over mutable reconstruction
- Keep integrations downstream from the core loop
- Make each stage inspectable and testable in isolation

## Failure Modes To Avoid

### Split truth

If GitHub, source repos, and the decision repo can all independently define task state, trust collapses.

### Task hallucination

If task proposals are not grounded in visible evidence, the product becomes decorative AI.

### UI-first implementation

If the dashboard is built before the data model stabilizes, engineering will spend time polishing the wrong abstractions.

## Recommended Implementation Order

1. decision repo initialization
2. observed-state scanner
3. recommendation engine
4. task proposal lifecycle
5. approval flow
6. dashboard generation
7. scheduled automation
8. optional integrations
