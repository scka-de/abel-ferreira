# Decide Engine

## Why This Document Exists

`decide` is the core of abel-ferreira.

Everything else exists to support, inspect, approve, or publish its output.

If `decide` is weak, the product becomes dashboardware with convincing prose.
If `decide` is trustworthy, the rest of the system becomes useful.

This document defines the target shape of the decision engine so implementation
can move toward a stable product idea instead of drifting through isolated
heuristics.

## The Product Question

abel-ferreira is not trying to answer:

- which repo looks busiest
- which repo changed most recently
- which repo has the most TODOs

It is trying to answer:

```text
Where should I spend my next hour, and why?
```

That is a portfolio decision, not an activity report.

## What A Good Decision Looks Like

A good `decide` result should:

- name the top focus clearly
- explain why now in plain language
- explain why competing repos lost
- produce a concrete next move, not only a score
- be inspectable from structured evidence
- remain deterministic and stable across rescans

The target user experience is not:

```text
alpha scored 63
```

It is closer to:

```text
Focus: alpha
Why now: high strategic value, near deadline, and an actionable next step is visible
Why not beta: blocked despite high value
Why not gamma: active but low current leverage
Next move: ship the onboarding fix before the deadline window tightens
```

## Design Constraints

The engine must preserve these constraints:

- deterministic by default
- useful without GitHub or agent integrations
- explicit evidence over opaque reasoning
- stable ids and comparable outputs across rescans
- no automatic execution
- no pretending low-confidence guesses are facts

## Decision Inputs

`decide` should combine three kinds of input:

1. Observed state
2. Explicit user-authored decision context
3. Derived decision logic

### Observed State

Observed state is factual scanner output.

Examples:

- last commit date
- commit activity windows
- dirty working tree
- branch count
- project type
- latest tag or manifest version
- workflow signals
- README / CLAUDE status and summaries
- TODO/FIXME markers
- CLAUDE.md presence

Observed state is necessary, but not sufficient.

### Decision Context

Decision context is explicit human input authored in the decision repo.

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

This is how the product starts to separate:

- urgent from merely noisy
- important from merely active
- intentionally dormant from neglected

### Derived Logic

Derived logic should turn inputs into a decision model, not only a weighted sum.

## Target Decision Model

The ideal engine should reason in four stages.

### 1. Eligibility

First decide whether a repo should even compete for focus now.

Typical gates:

- `doNotFocusBefore` in the future
- `blocked` with no useful local next step
- explicit archive role
- missing or invalid decision context that makes a recommendation misleading

This stage should answer:

```text
Is this repo eligible for attention now?
```

Output shape:

- `focus-now`
- `focus-later`
- `ignore-for-now`

`doNotFocusBefore` belongs here as a hard guard, not as a soft penalty.

### 2. Activation

Activation asks:

```text
Why should this repo pull attention now?
```

Signals can include:

- deadline proximity
- dirty in-flight work
- recent critical markers
- recent activity that indicates momentum worth preserving
- stale but strategically important work that needs revival

Activation is about timing pressure and pull.

### 3. Value

Value asks:

```text
If I spend the next hour here, how much leverage do I expect?
```

Signals can include:

- strategic value
- manual priority
- project role
- expected upside
- risk if ignored

Value is about return, not noise.

### 4. Readiness

Readiness asks:

```text
Can I make useful progress here right now?
```

Signals can include:

- whether the repo is blocked
- whether a next task is visible
- branch drift
- clarity from TODO/FIXME markers
- resume cost
- context freshness

Readiness is about friction and actionability.

## Recommendation Output

The engine should not only emit a score.

Each recommendation should include:

- `decisionState`
  - `focus-now`
  - `focus-later`
  - `ignore-for-now`
- `activation`
- `value`
- `readiness`
- `whyNow`
  - structured reasons for why the repo deserves attention
- `whyNotNow`
  - structured reasons that explain friction, gating, or disqualification
- `proposalClass`
  - a stable semantic category for the recommendation
- `comparisonWins`
  - how many other `focus-now` candidates this recommendation beats on balance
- `beats`
  - short comparison reasons that explain why this repo outranks other `focus-now` options
- `beatsOn`
  - structured comparison dimensions where the repo wins, such as `value`, `readiness`, or `deadline`
- `losesTo`
  - short comparison reasons that explain why this repo loses to stronger `focus-now` options
- `losesOn`
  - structured comparison dimensions where stronger `focus-now` candidates win
- `proposalTitle`
- structured evidence
- stable `proposalId`

The ranking should be downstream of the decision state.

That means:

- `focus-now` candidates rank above `focus-later`
- `focus-later` rank above `ignore-for-now`
- scores should only compare within a semantically valid set

The derived state may also include a small `topFocusContext` block that promotes:

- the chosen top focus
- why it won
- why the next one or two candidates lost

This keeps the hero-level explanation in the same truth model as the CLI and
snapshots.

## What The Engine Must Avoid

### Activity Theater

Recent activity is not the same as importance.

### Priority Theater

Manual priority alone should not overpower hard constraints like focus holds or
blocking conditions.

### Evidence Theater

A polished summary is not enough if the underlying evidence is weak.

### Proposal Instability

Wording changes must not churn proposal identity.

### Local Optima

The highest-activity repo is often not the best use of the next hour.

## What “Ideal” Means For V1

The first real version of `decide` does not need to be omniscient.

It does need to be honest and operational:

- reject obviously ineligible focus targets
- distinguish urgency from importance
- distinguish importance from readiness
- explain tradeoffs clearly
- stay deterministic enough for fixture testing

## Simulated Portfolio Testing

Yes: abel-ferreira should validate `decide` with simulated repos, not only with
isolated unit tests or one real personal portfolio.

The product needs small, adversarial fixture portfolios that behave like real
git repos.

That means tests should create temporary repositories with controlled signals:

- commit dates
- branches
- dirty working trees
- README / CLAUDE / TODO markers
- duplicate repo names across different roots
- explicit decision context in the decision repo

### Why Simulated Repos Matter

They let the project validate:

- cross-repo ranking
- rescans over time
- identity stability
- noisy versus strategic conflicts
- blocked versus ready tradeoffs
- deadline handling
- hold-window behavior

Without them, the engine is too easy to overfit to one developer's real
portfolio.

### Required Fixture Scenarios

At minimum, fixture portfolios should cover:

- quiet but high-value repo beating a noisier low-value repo
- blocked strategic repo losing to a ready second-best option
- repo under `doNotFocusBefore` being excluded from `focus-now`
- duplicate repo names across different roots
- stale repo with strategic value becoming a revival candidate
- active repo with high branch drift losing on readiness
- archive-role repo falling to `ignore-for-now`
- wording changes that preserve proposal identity

### Preferred Test Layers

Use all three:

1. Pure unit tests for scoring and classification helpers
2. Fixture portfolio tests using temporary git repos and real `scan -> decide`
3. Golden snapshot tests for stable recommendation output

## Implementation Path From Here

The next implementation steps should follow this order:

1. Lock the decision vocabulary
   - `focus-now`
   - `focus-later`
   - `ignore-for-now`
2. Turn hard constraints into actual gates
3. Separate ranking between eligible and ineligible candidates
4. Expand decision context carefully
   - likely next fields:
     - `expectedUpside`
     - `resumeCost`
     - `riskIfIgnored`
     - `nextTaskKnown`
5. Improve recommendation explanations around tradeoffs
6. Add adversarial fixture portfolios before broader heuristic expansion

## Non-Goal For This Doc

This is not a promise that abel-ferreira can infer perfect priority from local
signals alone.

It is a design target for building a decision engine that is:

- inspectable
- honest
- testable
- useful enough to earn daily use
