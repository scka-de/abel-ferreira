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
| Bootstrap | `init` | Creates a decision repo with git and config |
| Observe | `scan` | Reads commit activity, README/CLAUDE signals, TODOs, workflows |
| Rank | `decide` | Scores repos, proposes next tasks with evidence |
| Decide | `task` | Records your decision — required before anything is actionable |
| Persist | `save` | Commits and pushes state snapshots to your repo |
| Publish | `publish` | Generates a static dashboard, optionally to GitHub Pages |

**Core loop:**

```
init → scan → decide → task → save → publish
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
# 1. Create your decision repo inside an empty folder
mkdir my-decisions && cd my-decisions
abel-ferreira init --repos ../projects

# 2. Optionally add strategic context in abel-ferreira.config.json

# 3. Run the full loop
abel-ferreira scan                              # observe
abel-ferreira decide                            # rank
abel-ferreira task <proposal-id> --accept       # decide
abel-ferreira save                              # persist
abel-ferreira publish                           # dashboard (local)
abel-ferreira publish --remote                  # dashboard (GitHub Pages)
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

## Proposal Lifecycle

Every `decide` run produces a ranked list of proposals. Each proposal has a stable ID tied to its repo and class — decisions survive rescans.

```bash
# Accept — suppresses re-ranking until completed or dismissed
abel-ferreira task <proposal-id> --accept

# Accept and create a GitHub issue
abel-ferreira task <proposal-id> --accept --remote

# Mark work done
abel-ferreira task <proposal-id> --complete

# Postpone — auto-resurfaces after the expiry date
abel-ferreira task <proposal-id> --postpone 2026-05-01

# Dismiss
abel-ferreira task <proposal-id> --dismiss
```

```
suggested → accepted → completed
                     → dismissed
                     → postponed → (resurfaces) → suggested
                     → outdated  (repo removed from scan)
```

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

The hook fires only on `accepted` transitions. If it fails, the decision record is preserved but `ok: false` is returned — so scripts and CI will see the failure.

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

The automation runs `scan → decide → publish` and commits snapshots. It does **not** auto-accept proposals — that always requires a human decision.

---

## Status

The core loop is working:

### Init
Decision repo bootstrap with `git init`, scaffold, and configurable repo roots.

### Scan
Commit activity, README/CLAUDE signals, workflow detection, TODO/FIXME counts.

### Decide
Ranked recommendations with pairwise comparison, evidence, and confidence levels.

### Task
Full proposal lifecycle: accept, dismiss, postpone with expiry, complete. `--remote` creates a GitHub issue.

### Save
Commits and pushes state snapshots to the decision repo remote.

### Publish
Static dashboard with hero, proposal lifecycle, portfolio table, and decision timeline. `--remote` deploys to GitHub Pages.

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
bun test                    # run test suite (113 tests)
bun run typecheck           # TypeScript check
```

---

## Planned

- Project archetypes and portfolio health score

---

## License

[MIT](./LICENSE)
