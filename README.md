# abel-ferreira

**Portfolio intelligence for builders.**

> AI tools made execution cheap. The new bottleneck is attention.  
> abel-ferreira helps you decide which project deserves your next hour — with evidence, not gut feel.

abel-ferreira is an open-source CLI for builders who manage many repositories at once. It scans your portfolio, ranks where your attention should go next, proposes next tasks with visible evidence, and publishes a static dashboard you can review or share.

---

## Screenshots

**`abel-ferreira decide` — ranked recommendations in the terminal**

![CLI output showing ranked recommendations](https://raw.githubusercontent.com/scka-de/abel-ferreira/main/docs/assets/cli-decide.png)

**Dashboard published to GitHub Pages**

![Dashboard showing portfolio state and recommendations](https://raw.githubusercontent.com/scka-de/abel-ferreira/main/docs/assets/dashboard.png)

---

## Why This Exists

AI coding tools made execution cheap.

The new bottleneck is attention.

If you maintain 10, 20, or 50 repositories, the hardest question is no longer _"can I build this?"_ — it's _"what should I work on next, and why?"_

Most people answer that question with memory, recency bias, or whatever feels exciting. abel-ferreira replaces that with a visible, reviewable decision loop.

---

## What It Does

| Step | Command | What happens |
|---|---|---|
| Bootstrap | `init` | Creates a dedicated decision repo |
| Observe | `scan` | Reads commit activity, README/CLAUDE signals, TODOs, workflows |
| Rank | `decide` | Scores repos, proposes next tasks with evidence |
| Decide | `approve` | Records your decision — required before anything is actionable |
| Publish | `build` | Generates a static dashboard to GitHub Pages |

**Core loop:**

```
init → scan → decide → approve → build
```

abel-ferreira is not a project manager. It does not replace GitHub Issues, Linear, or Jira. It is a portfolio operating layer — a trustworthy answer to _"what should I work on next?"_

---

## Install

```bash
# Run directly — no install needed
bunx abel-ferreira init

# Or install globally
bun add -g abel-ferreira
```

Requires [Bun](https://bun.sh) ≥ 1.3.0.

---

## Quickstart

```bash
# 1. Create a decision repo next to your projects
bunx abel-ferreira init my-decisions
cd my-decisions

# 2. Edit abel-ferreira.config.json — point at your repos,
#    add strategic context in the decision.repos section

# 3. Run the full loop
bunx abel-ferreira scan                                        # observe
bunx abel-ferreira decide                                      # rank
bunx abel-ferreira approve my-decisions <proposal-id> accepted # decide
bunx abel-ferreira build                                       # publish
```

---

## Configuration

## `abel-ferreira.config.json`

```json
{
  "version": 1,
  "scan": {
    "roots": ["../projects", "../experiments"]
  },
  "decision": {
    "repos": {
      "my-product": {
        "strategicValue": 5,
        "expectedUpside": 4,
        "nextTaskKnown": true,
        "projectRole": "bet",
        "dependsOn": ["core-lib"]
      },
      "core-lib": {
        "strategicValue": 3
      },
      "legacy-tool": {
        "projectRole": "archive"
      },
      "client-work": {
        "deadline": "2026-06-01",
        "riskIfIgnored": 4
      }
    }
  },
  "hooks": {
    "onApprove": "gh issue create --title \"$ABEL_TITLE\" --repo \"$ABEL_REPO_NAME\""
  },
  "paths": {
    "observedCurrent": "state/observed/current.json",
    "derivedCurrent": "state/derived/current.json",
    "approvedCurrent": "state/approved/current.json",
    "snapshotsDir": "snapshots",
    "siteDir": "site"
  }
}
```

### Decision context fields

| Field | Type | Description |
|---|---|---|
| `strategicValue` | 1–5 | How important is this repo to your goals |
| `expectedUpside` | 1–5 | Upside if you focus here in the next hour |
| `riskIfIgnored` | 1–5 | Cost of neglecting this repo |
| `manualPriority` | 1–5 | Override the ranking signal weight |
| `resumeCost` | 1–5 | Cost to re-context-switch into this repo |
| `nextTaskKnown` | bool | You already know the next concrete step |
| `deadline` | ISO date | Hard deadline for this repo |
| `blocked` | bool | Blocked by an external dependency |
| `doNotFocusBefore` | ISO date | Hold focus until this date |
| `projectRole` | `bet` / `maintenance` / `cash-cow` / `archive` | Strategic role |
| `dependsOn` | string[] | Repos this one depends on — affects readiness scoring |

---

## Dependency Graph

Declare inter-repo dependencies to let the engine account for blocking relationships:

```json
{
  "decision": {
    "repos": {
      "core-lib": {},
      "main-product": { "strategicValue": 5, "dependsOn": ["core-lib"] }
    }
  }
}
```

Two effects apply automatically:

- **Downstream penalty** — if `core-lib` has low readiness, `main-product`'s readiness drops and `whyNotNow` explains why.
- **Upstream boost** — if `main-product` is high-value, `core-lib`'s value rises and `whyNow` surfaces `"unblocking this enables: main-product"`. Clearing the blocker becomes the recommended focus.

Unresolvable keys and cycles are silently ignored.

---

## Post-Approval Hooks

Run a shell command automatically when a proposal is accepted:

```json
{
  "hooks": {
    "onApprove": "gh issue create --title \"$ABEL_TITLE\" --repo \"$ABEL_REPO_NAME\""
  }
}
```

Context is injected as environment variables — use them with `$VAR` in your hook command:

| Variable | Value |
|---|---|
| `$ABEL_REPO_NAME` | Repo name |
| `$ABEL_REPO_PATH` | Absolute path to the repo on disk |
| `$ABEL_TITLE` | Proposal title |
| `$ABEL_PROPOSAL_CLASS` | e.g. `focus-fixme`, `focus-todo`, `deadline` |
| `$ABEL_WHY_NOW` | Joined reasons from the ranking engine |

The hook fires only on `accepted` transitions. If it fails, the approval record is preserved but `ok: false` is returned — so scripts and CI will see the failure.

---

## Proposal Lifecycle

Every `decide` run produces a ranked list of proposals. Each proposal has a stable ID tied to its repo and class — approvals survive rescans.

```bash
# Accept — suppresses re-ranking until completed or dismissed
abel-ferreira approve <dir> <proposal-id> accepted

# Mark work done
abel-ferreira approve <dir> <proposal-id> completed

# Postpone — auto-resurfaces after the expiry date
abel-ferreira approve <dir> <proposal-id> postponed --expires 2026-05-01

# Dismiss
abel-ferreira approve <dir> <proposal-id> dismissed
```

```
suggested → accepted → completed
                     → dismissed
                     → postponed → (resurfaces) → suggested
                     → outdated  (repo removed from scan)
```

---

## Automation

Copy `examples/abel-ferreira.yml` from this repo into `.github/workflows/` of your decision repo to run the loop daily and publish to GitHub Pages.

```yaml
on:
  schedule:
    - cron: "0 7 * * *"   # daily at 07:00 UTC
  push:
    branches: [main]
  workflow_dispatch:
```

The automation runs `scan → decide → build` and commits snapshots. It does **not** auto-approve — approval always requires a human decision.

---

## Status

The core loop is working:

### Init
Decision repo bootstrap and scaffold.

### Scan
Commit activity, README/CLAUDE signals, workflow detection, TODO/FIXME counts.

### Decide
Ranked recommendations with pairwise comparison, evidence, and confidence levels.

### Approve
Full proposal lifecycle with suppression, auto-aging, and expiry.

### Build
Static dashboard with hero, proposal lifecycle, portfolio table, and decision timeline.

### Dependency graph
Readiness penalties downstream and value boost upstream.

### Post-approval hooks
Shell command with template variable interpolation.

### GitHub Actions
Daily cron, snapshot commits, Pages deployment.

---

## Principles

### Trust over magic
Every recommendation shows its evidence. Nothing is a black box.

### Evidence over vibes
Scores are derived from observable signals — commit activity, structured context, deadlines, strategic values you set.

### Approval before action
Nothing is actionable without an explicit human decision. The engine proposes; you decide.

### Boring by default
No auto-execution, no AI agents running unsupervised, no surprises.

### Useful without integrations
Works with any git repo on disk. No API keys, no cloud accounts, no webhooks required.

---

## Development

```bash
bun run src/cli.ts --help   # run CLI locally
bun test                    # run test suite (82 tests)
bun run typecheck           # TypeScript check
```

---

## Planned

- GitHub Issues sync for approved proposals
- Project archetypes and portfolio health score

---

## License

[MIT](./LICENSE)
