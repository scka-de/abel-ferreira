# abel-ferreira — Portfolio Intelligence for Builders

> "gstack makes you fast on a project. abel-ferreira tells you which project to be fast on."

This document is the product spec.

Implementation details now live in:

- [`docs/architecture.md`](./docs/architecture.md)
- [`docs/data-model.md`](./docs/data-model.md)
- [`docs/decide.md`](./docs/decide.md)
- [`docs/testing-strategy.md`](./docs/testing-strategy.md)
- [`docs/system-design.md`](./docs/system-design.md)

## Problem Statement

AI coding tools (Claude Code, Cursor, Codex, gstack) have collapsed the cost of execution. A single builder can now maintain 10, 20, 30+ active repositories. But no tool answers the question that matters most: **where should I spend my next hour?**

The data to answer this question already exists — scattered across git logs, READMEs, CLAUDE.md files, package.json, CI status, open PRs, and TODO comments. But aggregation is not the real problem. The real problem is **turning scattered repo signals into a trusted recommendation**. Builders rely on gut feel, recency bias (whatever they touched last), or urgency (whatever is broken). Strategic allocation of time — the single highest-leverage decision a solo builder makes — is left to chance.

This problem compounds. Every hour spent on the wrong project is an hour not spent on the one with a regulatory deadline in 3 months, or the one whose dependency just got an update, or the one that shares 80% of its logic with another project that already solved the same problem.

**Who experiences this most painfully:** Solo builders with 10-50 repositories and no operating system for portfolio-level prioritization. Open-source maintainers and small teams may benefit later, but v1 is built for the single person deciding where to spend a scarce block of focus.

**Cost of not solving it:** Stalled projects that could have shipped, duplicated effort across repos, missed timing windows, and builder burnout from context-switching without strategy.

### Product Thesis

abel-ferreira should not be a prettier way to inspect repositories. It should be the fastest trustworthy answer to one question:

**What should I work on next, and why?**

The dashboard is supporting evidence. The product is the recommendation engine plus the proof behind the recommendation.

### Core Product Shape

abel-ferreira creates a dedicated **decision repo** for the user.

That repo becomes the operational hub for:

- portfolio configuration
- scanned portfolio state
- ranked recommendations
- proposed next tasks with evidence
- approved tasks and execution hooks
- a publishable GitHub Pages view

The key product loop is:

`init -> scan -> decide -> task -> status -> save -> publish`

Everything else is in service of making that loop useful enough to become a daily habit.

---

## Goals

1. **Reduce decision overhead** — A builder should know in under 30 seconds which project deserves attention now, backed by evidence not gut feel.
2. **Produce a recommendation the user can trust** — Every prioritization output must cite the signals behind it so the user can quickly accept, reject, or tune it.
3. **Make portfolio health visible** — Transform invisible decay (stale branches, abandoned PRs, rotting TODOs) into a visible, scannable portfolio state.
4. **Surface hidden connections** — Automatically detect shared dependencies, duplicated patterns, and cross-project opportunities that a human scanning 20+ repos would miss.
5. **Zero-friction adoption** — Running `bunx abel-ferreira` in a Projects directory should produce value in under 60 seconds, with zero configuration.
6. **Be genuinely useful to others** — This is not a personal tool wrapped in OSS. The design must be general enough that any multi-repo builder gets value on day 1.

---

## Non-Goals

1. **Not a project management tool** — abel-ferreira does not replace Linear, Jira, or GitHub Issues. It reads signals; it does not manage tasks. Reason: the market is saturated and the value is in intelligence, not CRUD.
2. **Not an MCP server** — No protocol dependencies. It is a CLI that generates static output. Reason: maximum portability, minimum coupling. Anyone with Node.js can use it.
3. **Not a SaaS or paid product** — Fully open-source, MIT license, no telemetry, no accounts, no cloud. Reason: trust is everything for a tool that reads your repos. And the distribution advantage of pure OSS outweighs monetization at this stage.
4. **Not tied to gstack or Claude Code** — Works with any repo structure. gstack/CLAUDE.md awareness is a bonus, not a requirement. A Python-only developer with 10 Django repos should get equal value.
5. **Not a real-time daemon** — Runs on-demand or via cron/GitHub Action. No background process. Reason: simplicity, predictability, lower barrier.
6. **Not dashboard-first** — The UI exists to justify and inspect prioritization decisions. If a feature makes the dashboard richer but the recommendation no better, it is not core.
7. **Not heuristic theater** — abel-ferreira should avoid noisy signals that look intelligent but are not reliably actionable. False confidence is worse than missing data.
8. **Not autonomous task creation** — abel-ferreira may propose tasks, but task creation and execution require explicit human approval. Recommendation without control is useful; automation without trust is not.

---

## User Stories

### Solo Builder (primary persona)

- As a solo builder with 15+ repos, I want to run one command and get a ranked recommendation for what to work on next so that I stop defaulting to whatever I touched last.
- As a solo builder, I want each recommendation to explain itself in plain language so that I can decide whether to trust it in under 30 seconds.
- As a solo builder, I want abel-ferreira to create a dedicated decision repo so that I have one stable place to see portfolio state, approve next tasks, and track what was chosen over time.
- As a solo builder, I want to see a momentum score per project (accelerating vs. stalling) so that I can identify projects that are dying before I notice.
- As a solo builder, I want suggested next tasks to include visible evidence so that I can approve them confidently before they are turned into action.
- As a solo builder, I want to see connections between my projects (shared deps, similar patterns, potential code reuse) so that I stop solving the same problem twice in different repos.
- As a solo builder, I want a public GitHub Pages dashboard of my portfolio so that I can share my builder profile and track my own progress over time.
- As a solo builder preparing for a deadline (e.g., EU regulation going live in July), I want the tool to flag projects with time-sensitive context so that I do not miss critical windows.

### Open-Source Maintainer

- As an OSS maintainer with many repos, I want to see which repos have stale PRs, unanswered issues, or abandoned branches so that I can triage my maintenance debt.
- As an OSS maintainer, I want a health score per repo that considers CI status, test coverage trends, and community activity so that I know where to invest effort.

### Small Team

- As a small team lead, I want to see the portfolio dashboard of our org's repos so that standup discussions are data-driven, not anecdotal.
- As a team member, I want to understand how my repo relates to other team repos (shared libraries, upstream dependencies) so that I coordinate changes effectively.

### Product Quality Bar

- If abel-ferreira cannot say why a project is ranked first, it has failed.
- If abel-ferreira proposes a task but cannot show the evidence behind that proposal, it has failed.
- If the recommendation output is ignored and the dashboard is only glanced at, the product has become dashboardware.
- If alerts create more false positives than real action, trust will collapse and usage will decay.

---

## Scope

### Core Scope (P0)

**P0.0 — Decision Repo Initialization**
Create a dedicated repository that becomes the user's portfolio command center.

Acceptance criteria:
- [ ] `bunx abel-ferreira init` creates a new git repo or initializes abel-ferreira in an existing empty repo
- [ ] The decision repo stores configuration, generated data, approved tasks, and static site output
- [ ] The decision repo contains a clear onboarding flow for adding local repo roots
- [ ] The decision repo is usable without requiring Claude, Codex, or any external AI integration
- [ ] The structure makes it obvious what is generated vs. user-authored

**P0.1 — CLI Scanner**
Scan a directory of repos and extract structured metadata from each.

Acceptance criteria:
- [ ] `bunx abel-ferreira scan ~/Projects` scans all subdirectories containing `.git`
- [ ] For each repo, extracts: name, description (from README first line or package.json), primary language, last commit date, commit frequency (last 7/30/90 days), open branches count, latest tag/version, dependencies (from package.json, Cargo.toml, pyproject.toml, go.mod)
- [ ] Reads and parses CLAUDE.md if present (extracts project description, status, tech stack)
- [ ] Reads and parses README.md first section if present
- [ ] Outputs `portfolio.json` — a single structured file with all metadata
- [ ] Completes scan of 30 repos in under 10 seconds
- [ ] Works on macOS and Linux. Windows best-effort.
- [ ] Zero configuration required — sensible defaults for everything

**P0.2 — Momentum Score**
Calculate a momentum score per project indicating whether it is accelerating, stable, or stalling.

Acceptance criteria:
- [ ] Score based on: commit frequency trend (last 7d vs 30d vs 90d), recency of last commit, branch activity, presence of recent TODOs/FIXMEs
- [ ] Score expressed as one of: 🔥 Accelerating, ✅ Active, 😴 Dormant, 💀 Stale, 🗄️ Archived
- [ ] Threshold for each category is configurable via `abel-ferreira.config.json` (optional file)
- [ ] Score calculation is deterministic (same input → same output, no LLM needed)

**P0.3 — Staleness Detector**
Flag repos with signs of neglect or decay.

Acceptance criteria:
- [ ] Detects: branches older than 30 days with no merge, uncommitted changes in working directory, TODO/FIXME count and trend, CI failures (if `.github/workflows` present and last run status readable)
- [ ] Each finding has severity (info, warning, critical) and actionable description
- [ ] Output included in `portfolio.json` under `alerts` key per project
- [ ] Signals with high false-positive risk are excluded from v1 or clearly labeled as low-confidence

**P0.4 — Focus Recommender**
Suggest which project to work on next.

Acceptance criteria:
- [ ] Produces a ranked list of projects based on momentum, staleness alerts, time since last touched, optional user-defined priority labels, and optional deadlines from `abel-ferreira.config.json`
- [ ] Output includes a short explanation per recommendation, for example: `"compliance-tool: launch deadline in 89 days + 3 critical alerts + no commits in 2 weeks"`
- [ ] Explanation cites the exact signals used in scoring
- [ ] No LLM required — deterministic algorithm
- [ ] User can tune weights and thresholds in config without changing code

**P0.5 — Task Proposal with Evidence**
Suggest concrete next tasks, but require approval before they become actionable.

Acceptance criteria:
- [ ] For the top recommended projects, abel-ferreira proposes 1-3 next tasks
- [ ] Each task proposal includes evidence drawn from repo state, for example CLAUDE.md, README, recent commits, open branches, TODO/FIXME patterns, or configured deadlines
- [ ] Proposed tasks are clearly labeled as suggestions, not facts
- [ ] User can approve, reject, or ignore each proposal
- [ ] Approved tasks are persisted in the decision repo in a structured format
- [ ] No task is auto-created in GitHub or dispatched to an external agent without explicit approval

**P0.6 — Static Dashboard (GitHub Pages)**
Generate a static site from `portfolio.json` that visualizes the portfolio and makes the recommendation inspectable.

Acceptance criteria:
- [ ] `bunx abel-ferreira publish` generates a static site in `./site/` directory
- [ ] Dashboard leads with: recommended next project, top 3 ranked projects, and the reasons for each
- [ ] Dashboard also shows: table of all projects sortable by momentum/name/last-commit, individual project cards with tech stack badges + momentum indicator + alerts, portfolio-level stats (total repos, active count, language breakdown, total commits this month)
- [ ] Site is a single HTML file with embedded CSS/JS (no build step needed for the site itself)
- [ ] Works as GitHub Pages (push `./site/` to `gh-pages` branch or `docs/` folder)
- [ ] Responsive design (usable on mobile)
- [ ] Dark mode by default (builder aesthetic)
- [ ] Versioned snapshots can be committed in the decision repo to show historical evolution over time

**P0.7 — GitHub Action**
Provide a reusable GitHub Action that runs the scan + build on schedule.

Acceptance criteria:
- [ ] User adds a workflow file to their portfolio repo
- [ ] Action checks out the portfolio repo, runs scan on configured repos, builds site, pushes to gh-pages
- [ ] Supports scanning repos by: local directory listing (for self-hosted runners) or GitHub API (scan all repos for a user/org)
- [ ] Runs on cron schedule (default: daily at 6am UTC)
- [ ] Example workflow in README that works in under 5 minutes of setup

### Expansion Scope (P1)

**P1.0 — GitHub Task Sync**
Optionally synchronize approved tasks with GitHub Issues.

Acceptance criteria:
- [ ] User can map approved task proposals to GitHub Issues in the decision repo or source repos
- [ ] Sync is opt-in and explicit
- [ ] abel-ferreira keeps a link between the approved task record and the GitHub Issue
- [ ] Failed syncs are visible and recoverable

**P1.1 — Dependency Graph**
Visualize relationships between projects.

Acceptance criteria:
- [ ] Detect shared npm/pip/cargo dependencies between projects
- [ ] Detect internal dependencies (project A depends on project B as git submodule or local path)
- [ ] Render as interactive force-directed graph on dashboard (D3 or similar)
- [ ] Clicking a connection shows which dependencies are shared

**P1.2 — Cross-Project Opportunity Detection**
Identify synergies and duplications across repos.

Acceptance criteria:
- [ ] Detect similar file patterns (e.g., two repos both have `src/lib/compliance/` with similar structure)
- [ ] Detect similar dependencies at similar versions (potential shared library extraction)
- [ ] Generate "connection insights" in natural language: "project-a and project-b both depend on drizzle-orm + PostgreSQL — consider extracting shared DB layer"
- [ ] This is the one module that MAY use an LLM (optional, off by default, user provides own API key)
- [ ] This module is blocked on proving the core recommendation engine is already useful without it

**P1.3 — Timeline View**
Show portfolio activity over time.

Acceptance criteria:
- [ ] GitHub-style contribution heatmap but across all repos (color-coded by project)
- [ ] Shows which projects received attention each week
- [ ] Reveals patterns: "you work on the compliance tool on Mondays and the analytics app on weekends"

**P1.4 — Agent Dispatch Hooks**
After approval, allow external coding agents to pick up approved tasks.

Acceptance criteria:
- [ ] Approved tasks can expose a machine-readable hook for Claude/Codex/gstack-style workflows
- [ ] Hook payload includes task description, evidence, target repo, and status fields
- [ ] Task execution status can flow back into the decision repo
- [ ] This is integration-oriented, not required for the core value loop

**P1.5 — Project Archetypes**
Auto-categorize projects by their nature.

Acceptance criteria:
- [ ] Detect project type: SaaS product, library/package, CLI tool, static site, mobile app, learning/experiment, abandoned
- [ ] Based on file structure heuristics (has `app/` + `api/` = SaaS, has `bin/` + `lib/` = CLI, etc.)
- [ ] Archetype shown as badge on dashboard

### Future Scope (P2)

**P2.1 — Multi-User / Org Mode** — Aggregate portfolios from multiple team members. Design data format to support this without breaking single-user mode.

**P2.2 — Webhooks / Notifications** — Push alerts when a project crosses a staleness threshold. Could integrate with Slack, Discord, or email.

**P2.3 — gstack Integration** — If gstack is detected, pull richer data: sprint history, learnings, review scores. This is a plugin, not core.

**P2.4 — Historical Tracking** — Store weekly snapshots of `portfolio.json` to track portfolio evolution over time. Show trends in dashboard.

**P2.5 — Plugin System** — Allow community-contributed scanners (e.g., scan Terraform state, Kubernetes manifests, Figma projects).

---

## Success Metrics

### Leading Indicators (first 30 days post-launch)

| Metric | Target | Stretch | Measurement |
|--------|--------|---------|-------------|
| GitHub stars | 100 | 500 | GitHub API |
| Unique cloners (npx installs) | 50 | 200 | npm download stats |
| Issues/PRs from community | 5 | 20 | GitHub |
| Time to first value (new user) | < 60 seconds | < 30 seconds | README walkthrough test |
| Dashboard deployments (GH Pages) | 10 | 50 | Track via optional badge |
| Recommendation accepted by dogfooding user | > 50% of days | > 75% of days | Personal daily log |
| Approved task proposals per week | 5 | 15 | Decision repo history |

### Lagging Indicators (3 months)

| Metric | Target | Stretch | Measurement |
|--------|--------|---------|-------------|
| Weekly active users (re-running scan) | 30 | 100 | npm weekly downloads |
| Community contributors | 3 | 10 | GitHub contributors |
| Fork count | 20 | 100 | GitHub |
| Mentions in AI/dev community | 5 articles/posts | Featured in newsletter | Web search |
| Personal dogfooding: time-to-decision | < 30 sec (from current ~5 min) | Automatic via cron | Self-measurement |
| Recommendation trust rate | > 70% | > 85% | User survey / dogfooding log |
| Task proposal approval rate | > 40% | > 60% | Decision repo history |

---

## Technical References

The implementation-oriented material has been split out on purpose:

- Architecture and boundaries: [`docs/architecture.md`](./docs/architecture.md)
- Data model and lifecycle rules: [`docs/data-model.md`](./docs/data-model.md)
- Operational loop and system behavior: [`docs/system-design.md`](./docs/system-design.md)
- Delivery sequencing: [`docs/roadmap.md`](./docs/roadmap.md)

---

## Open Questions

| # | Question | Owner | Blocking? |
|---|----------|-------|-----------|
| 1 | Should the GitHub Action mode scan repos via GitHub API (public repos only) or require a self-hosted runner for private repos? | Engineering | No — support both, document tradeoffs |
| 2 | How to handle monorepos? Should each workspace/package count as a separate "project"? | Engineering | No — v1 treats each git root as one project; monorepo awareness in P2 |
| 3 | Should the dashboard support portfolio comparison (my portfolio vs. another user's public portfolio)? | Product | No — defer to P2 |
| 4 | Is Bun-only acceptable for v1, or must Node.js work from day 1? | Engineering | Yes — decide before starting. Recommendation: Bun primary, npx compat from day 1 |
| 5 | Should we detect and parse Obsidian vaults in the portfolio as a project type? | Product | No — interesting but out of scope for v1 |
| 6 | Name: is "abel-ferreira" the final name? Could be controversial. Alternatives: "Stratego", "Overwatch", "Portfolio Pulse" | Product/Marketing | No — ship with abel-ferreira, rename if community feedback suggests it |
| 7 | Should the decision repo live as a standalone repo or be initializable inside an existing empty repo? | Engineering | No — support both |
| 8 | Should approved tasks sync to source repos or stay centralized in the decision repo by default? | Product/Engineering | No — central by default, sync optional |

## Core Risks

1. **Dashboardware risk** — Users may enjoy browsing the site but still ignore the recommendation. If that happens, the product is not solving the main job.
2. **False-positive risk** — Noisy heuristics will destroy trust quickly. It is better to omit weak signals than to look smart and be wrong.
3. **Persona dilution risk** — Building for solo builders, OSS maintainers, and teams at once will blur the product and weaken the onboarding story.
4. **Static-only ceiling** — A static dashboard is excellent for trust and distribution, but may cap long-term engagement unless the recommendation loop becomes habit-forming.
5. **Task hallucination risk** — Suggesting next tasks from weak evidence will feel magical in demos and useless in real life.
6. **Automation trust gap** — Dispatching external agents before users trust recommendation quality will make the product feel reckless.

---

## Timeline Considerations

**Hard deadline:** None external. But dogfooding value is immediate — every day without this tool is a day of suboptimal time allocation across a large portfolio of repos.

**Suggested phasing:**

| Phase | Scope | Timeline |
|-------|-------|----------|
| **v0.1** | P0.0 (decision repo init) + P0.1 (scanner) + P0.2 (momentum) + P0.3 (staleness) | 1 sprint (1-2 days with Claude Code) |
| **v0.2** | P0.4 (focus recommender) with explainable ranking output in CLI and JSON | 1 sprint |
| **v0.3** | P0.5 (task proposal with evidence) + approval flow in decision repo | 1 sprint |
| **v0.4** | P0.6 (static dashboard) — recommendation-first single HTML file + timeline snapshots | 1 sprint |
| **v0.5** | P0.7 (GitHub Action) + README + examples + npm publish | 1 sprint |
| **v1.0** | P1.0 (GitHub task sync) + P1.1 (dependency graph) + P1.2 (cross-project detection) + P1.3 (timeline polish) + P1.4 (agent hooks) + P1.5 (archetypes) | 1-2 sprints |

**Total to v1.0:** ~5-7 days of focused building (with gstack/Claude Code).

**Dependencies:** None. Fully self-contained. No external APIs required for core functionality.

---

## Why This Wins

1. **The problem is real and growing** — AI tools are creating multi-project builders faster than project management tools can adapt.
2. **Zero competition in this exact niche** — Project management tools (Linear, Notion) manage tasks *within* projects. abel-ferreira manages attention *across* projects. Nobody does this.
3. **Perfect distribution** — gstack's audience (solo builders using AI tools) is exactly the audience that has this problem. One tweet from someone who uses both creates a flywheel.
4. **Dogfooding from day 1** — A builder with a large real portfolio can validate the product immediately. The resulting dashboard is both the first user test and a strong marketing asset.
5. **Low effort, high signal** — v0.1 is genuinely useful in 1-2 days of work. The ROI starts immediately.
6. **The product can earn trust without AI magic** — If the deterministic recommendation is good, users will trust the product. If it is not, adding an LLM later will not save it.
