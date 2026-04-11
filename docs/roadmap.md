# Roadmap

This roadmap is intentionally biased toward the core trust loop:

```text
init -> scan -> decide -> task -> status -> save -> publish
```

abel-ferreira only works if that loop is genuinely useful before any optional integrations are added.

## Roadmap Principles

- Core value before ecosystem polish
- Trust before automation
- Evidence before magic
- Local-first before platform-specific integrations
- Small, testable milestones over broad speculative scope

## Phase 0: Foundation

Goal: create the minimum project skeleton and lock the contracts that everything else will depend on.

### Deliverables

- repository scaffold
- CLI command surface
- initial decision repo layout
- initial JSON schemas and file naming
- fixture portfolio strategy
- basic test harness

### Exit Criteria

- the repo can explain itself to an OSS contributor
- the decision repo shape is stable enough to start implementation
- fixture-based testing can begin immediately

## Phase 1: Decision Repo + Observed State

Goal: create the product's source-of-truth repo and ingest facts from source repositories.

### Deliverables

- `abel-ferreira init`
- config file generation
- local repo root onboarding
- `abel-ferreira scan`
- observed-state snapshots
- current pointers for observed state

### Key Questions

- what is the minimum config needed for onboarding?
- how should repo ids be generated and stabilized?
- what belongs in observed state vs. derived state?

### Exit Criteria

- a user can initialize a decision repo
- a user can scan a set of local repos
- observed outputs are deterministic and testable

## Phase 2: Recommendation Engine

Goal: answer the portfolio-level prioritization question with clear evidence.

### Deliverables

- explicit decision vocabulary
- eligibility gates for `focus-now`, `focus-later`, and `ignore-for-now`
- activation / value / readiness model
- ranked project recommendations within valid decision states
- structured evidence records
- derived-state snapshots
- adversarial fixture portfolios for recommendation validation

### Key Questions

- which heuristics are trustworthy enough for v1?
- which signals should be excluded because they create false confidence?
- how should deadlines and manual priorities be weighted?
- which inputs are hard guards versus soft signals?
- how do we prove the engine is making a decision rather than producing activity theater?

### Exit Criteria

- the CLI can classify which repos deserve attention now versus later
- each ranking result includes human-readable justification
- simulated repo fixtures cover adversarial recommendation scenarios

## Phase 3: Task Proposals + Approval Flow

Goal: turn project ranking into actionable next-step suggestions without crossing the trust boundary.

### Deliverables

- task proposal generation
- proposal lifecycle support
- `suggested`, `accepted`, `dismissed`, `postponed`, `outdated`, `refined` states
- `abel-ferreira task`
- approved-action persistence

### Key Questions

- which evidence types are good enough to support task proposals?
- when does a proposal become `outdated`?
- how should refined proposals preserve lineage?

### Exit Criteria

- top-ranked projects include task proposals
- the user can approve or reject them explicitly
- proposal history survives rescans

## Phase 4: Static Dashboard + Timeline

Goal: make the decision loop visible, inspectable, and shareable.

### Deliverables

- `abel-ferreira publish`
- recommendation-first static dashboard
- portfolio summary views
- task proposal inspection
- timeline-friendly snapshot rendering
- GitHub Pages-ready output

### Key Questions

- what belongs above the fold?
- how should current state vs. historical state be distinguished visually?
- what makes the dashboard useful instead of decorative?

### Exit Criteria

- the dashboard clearly shows what to work on next
- the reasoning behind that recommendation is inspectable
- historical changes are visible enough to support reflection

## Phase 5: OSS Hardening

Goal: make the project pleasant to adopt, inspect, and contribute to.

### Deliverables

- polished README and examples
- contributor docs aligned with real architecture
- stable file layouts and naming
- stronger fixture coverage
- CLI output cleanup
- release checklist

### Exit Criteria

- a new contributor can understand the product and run tests quickly
- docs match actual implementation
- public repository presentation is coherent

## Phase 6: Automation And Integrations

Goal: connect the core loop to systems around it without making those systems part of the foundation.

### Deliverables

- GitHub Actions automation
- optional GitHub Issues sync
- optional execution hooks for Claude/Codex/gstack-style flows
- status update callbacks into the decision repo

### Key Questions

- which integration points are stable enough to standardize?
- how do we prevent integrations from bypassing approval?
- how do we keep the local-first trust model intact?

### Exit Criteria

- integrations are opt-in
- core functionality remains fully useful when integrations are disabled
- execution status can flow back without corrupting core state

## Phase 7: Portfolio Intelligence Expansion

Goal: add richer cross-project insight only after the core loop proves itself.

### Deliverables

- dependency graph
- cross-project opportunity detection
- richer timeline analysis
- project archetypes

### Key Questions

- does each new feature improve real decisions or only improve presentation?
- which insights deserve structured treatment versus experimental status?

### Exit Criteria

- each added feature improves prioritization or decision quality
- no feature weakens the trust model or muddies the core workflow

## Explicitly Deferred

These are intentionally not part of the early roadmap:

- SaaS hosting
- telemetry-dependent core functionality
- mandatory GitHub integration
- autonomous task creation
- agent dispatch without approval
- team-first org workflows

## Success Conditions

The roadmap is working if:

- the decision repo becomes the user's daily point of entry
- recommendation quality improves over time without becoming opaque
- task proposals feel grounded, not theatrical
- contributors can understand the architecture without reverse-engineering it
