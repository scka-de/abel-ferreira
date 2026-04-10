# Data Model

## Model Philosophy

abel-ferreira separates three kinds of information:

1. what the system observed
2. what the system inferred
3. what the user approved

That separation is not cosmetic.

It is the trust model of the product.

In practice, there is also a small layer of user-authored decision context in
`abel-ferreira.config.json`.

That context is not observed state.
It is an explicit input into the decision engine.

## Layers

```text
observed state
    |
    v
derived recommendations
    |
    v
approved actions
```

## Layer 1: Observed State

Observed state contains facts gathered from configured repositories.

Examples:

- repo name
- repo description
- manifest version when available
- last commit date
- commit activity windows
- latest tag
- dirty working tree status
- workflow presence and workflow count
- workflow names
- workflow intent signals
- branch count
- project type inferred from common manifests
- primary language
- dependency names from common manifests
- README summary
- README headings
- README status when explicitly present
- CLAUDE summary
- structured CLAUDE status and tech stack when explicitly present
- CLAUDE.md presence
- TODO/FIXME counts across tracked guidance files
- CI status when available

Observed state must not contain:

- ranked priorities
- task suggestions
- user intent
- raw absolute filesystem paths
- copied private repo content

## Decision Inputs

The decision engine may also use explicit, user-authored context per repo.

Examples:

- `manualPriority`
- `strategicValue`
- `expectedUpside`
- `riskIfIgnored`
- `resumeCost`
- `nextTaskKnown`
- `deadline`
- `blocked`
- `doNotFocusBefore`
- `projectRole`

These inputs should remain:

- optional
- versioned
- human-editable
- clearly distinct from observed facts

## Layer 2: Derived Recommendations

Derived recommendations are deterministic outputs built from observed state.

Examples:

- portfolio ranking
- decision state (`focus-now`, `focus-later`, `ignore-for-now`)
- activation score
- value score
- readiness score
- momentum classification
- alert severity
- task proposals
- evidence bundles

Derived recommendations are allowed to be wrong.

That is why they must remain distinct from both facts and approved decisions.

## Layer 3: Approved Actions

Approved actions capture explicit user decisions.

Examples:

- accepted task proposals
- dismissed task proposals
- postponed task proposals
- manually refined proposals
- future sync metadata

Approved actions represent product state that should survive rescans.

## Proposal Lifecycle

Task proposals are first-class records.

Supported states:

- `suggested`
- `accepted`
- `dismissed`
- `postponed`
- `outdated`
- `refined`

### State meaning

- `suggested`: current proposal created by the decision engine
- `accepted`: explicitly chosen by the user
- `dismissed`: explicitly rejected by the user
- `postponed`: still valid, but intentionally deferred
- `outdated`: no longer valid because source conditions changed
- `refined`: replaced by a better or more specific follow-up proposal

## Evidence Model

Each task proposal should carry structured evidence plus a human-readable summary.

Suggested shape:

```json
{
  "summary": "Focus on onboarding cleanup before the deadline window tightens.",
  "items": [
    {
      "type": "deadline",
      "source": "config.deadlines",
      "value": "2026-07-19",
      "confidence": 1.0
    },
    {
      "type": "staleness_alert",
      "source": "scanner.alerts",
      "value": "3 critical alerts",
      "confidence": 0.9
    }
  ]
}
```

## Snapshots

Snapshots are append-only.

Each core step should produce immutable records that can be used for:

- timeline views
- debugging
- fixture testing
- auditability

Recommended pattern:

- immutable snapshot files
- lightweight `current` pointers for active state

## Suggested File Families

These names are placeholders, but the boundaries matter:

- `state/observed/current.json`
- `state/derived/current.json`
- `state/approved/current.json`
- `snapshots/observed/*.json`
- `snapshots/derived/*.json`
- `snapshots/approved/*.json`

## Identity Rules

At minimum, records should be identifiable by:

- stable repo id
- snapshot id
- proposal id
- timestamps

If a proposal is refined or becomes outdated, that transition should be traceable.

## Testing Implication

The model should be easy to validate with golden fixture portfolios.

That means:

- deterministic outputs
- stable identifiers where possible
- explicit timestamps
- minimal hidden behavior
