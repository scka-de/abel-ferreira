# Testing Strategy

## Why This Exists

abel-ferreira does not live or die on parser correctness alone.

It lives or dies on whether `decide` behaves sanely across messy portfolio
conditions:

- repositories at different maturity levels
- products at different lifecycle stages
- founders with different priorities
- signal quality ranging from rich to poor

That means the test strategy must validate decisions across scenario classes,
not only isolated helper functions.

## Validation Layers

Use three layers together:

1. Unit tests
   - scoring helpers
   - classification helpers
   - identity stability
2. Simulated portfolio tests
   - temporary git repos created during test runs
   - real `scan -> decide` behavior
3. Golden output checks
   - stable recommendation shape
   - stable proposal classes
   - dashboard rendering

## Decide Matrix

The matrix below is the minimum target surface for the recommendation engine.

### Repository Maturity

- `new bet`
  - low history
  - unclear signals
  - high strategic upside
- `active build`
  - recent commits
  - visible TODO/FIXME
  - low resume cost
- `mature maintenance`
  - stable codebase
  - fewer visible tasks
  - important but not exciting
- `legacy archive`
  - cold repo
  - intentionally deprioritized

### Product Lifecycle

- `discovery`
  - ambiguous direction
  - weak repo signals
- `build`
  - active changes
  - checkpoint and drift signals matter
- `launch window`
  - deadlines and risk if ignored matter most
- `maintenance`
  - reliability work and low-noise prioritization matter
- `parked`
  - hold windows and archive logic matter

### Founder Priority Modes

- `deadline-driven`
  - urgent delivery dominates
- `strategic leverage`
  - highest upside wins over local noisiness
- `maintenance debt`
  - reliability and accumulation of friction dominate
- `portfolio pruning`
  - the system should avoid reviving low-value repos by accident

### Signal Quality

- `rich signals`
  - dirty tree
  - TODO/FIXME
  - branches
  - recent commits
- `medium signals`
  - recent commits but weak task markers
- `weak signals`
  - almost no local evidence
  - decision must rely more on explicit context
- `misleading signals`
  - noisy TODO/FIXME or branch activity that should not beat strategic context

## Required Fixture Portfolios

Each fixture should represent a reusable scenario, not just a single assertion.

Current or planned fixture families:

- `blocked-vs-ready`
  - compares a strategically important blocked repo against a ready second-best option
- `quiet-high-upside`
  - validates that explicit leverage can beat noisy local activity
- `maturity-spectrum`
  - mixes new bet, active build, maintenance, and archive repos
- `lifecycle-spectrum`
  - mixes discovery, launch-window, maintenance, and parked products
- `signal-quality-spectrum`
  - compares rich, weak, and misleading signal quality across otherwise similar repos

## What The Decide Tests Must Prove

At minimum, tests should prove:

- a repo can win despite weak local signals when explicit context is strong
- a noisy repo can lose when its leverage is low
- blocked repos split correctly between `focus-now` and `focus-later`
- archive and hold states are treated as semantic gates
- low-signal repos do not produce fake confidence
- wording can evolve without breaking proposal identity
- proposal classes remain stable enough for history and approvals

## Anti-Goals

Do not treat these as sufficient:

- only testing one real personal portfolio
- only testing raw JSON snapshots
- only testing ranking with synthetic arrays
- only testing successful “happy path” portfolios

## Next Expansion

After the current phase, add:

- fixture metadata describing the intended winner and loser
- snapshot tests for `whyNow` and `whyNotNow`
- more explicit scenario naming in the test output
