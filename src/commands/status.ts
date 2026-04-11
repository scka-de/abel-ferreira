import { resolve } from "node:path";
import type {
  ApprovedProposalRecord,
  CommandDefinition,
  DerivedStateSnapshot,
  Recommendation
} from "../contracts/types.ts";
import { readDecisionRepoConfig } from "../lib/config.ts";
import { readApprovedState, readDerivedState } from "../lib/approve.ts";

// ── ANSI color helpers (inline, no-color aware) ────────────────────────────

const isTTY = process.stdout.isTTY && !process.env.NO_COLOR;

const c = {
  bold:   (s: string) => isTTY ? `\x1b[1m${s}\x1b[0m` : s,
  dim:    (s: string) => isTTY ? `\x1b[2m${s}\x1b[0m` : s,
  green:  (s: string) => isTTY ? `\x1b[32m${s}\x1b[0m` : s,
  yellow: (s: string) => isTTY ? `\x1b[33m${s}\x1b[0m` : s,
  cyan:   (s: string) => isTTY ? `\x1b[36m${s}\x1b[0m` : s,
};

function pad(s: string, width: number): string {
  return s.length >= width ? s : s + " ".repeat(width - s.length);
}

function formatDate(iso: string): string {
  return iso.slice(0, 10);
}

function renderOpenRow(record: ApprovedProposalRecord): string {
  const icon =
    record.state === "accepted"
      ? c.green("✓")
      : c.yellow("⏸");

  const name = pad(record.repoName, 22);
  const state = pad(record.state, 14);
  const cls = pad(record.proposalClass, 14);

  let tail: string;
  if (record.state === "postponed" && record.expiresAt) {
    tail = c.dim(`until ${record.expiresAt}`);
  } else {
    tail = c.dim(`since ${formatDate(record.decidedAt)}`);
  }

  return `  ${icon} ${c.bold(name)} ${c.dim(state)} ${cls} ${tail}`;
}

function renderPendingRow(rec: Recommendation): string {
  const icon = c.dim("·");
  const name = pad(rec.repoName, 22);
  const state = pad("suggested", 14);
  const cls = rec.proposalClass;

  return `  ${icon} ${c.dim(name)} ${c.dim(state)} ${cls}`;
}

function renderClosedRow(record: ApprovedProposalRecord): string {
  const icon = c.dim("✗");
  const name = pad(record.repoName, 22);
  const state = pad(record.state, 14);
  const cls = pad(record.proposalClass, 14);
  const date = c.dim(formatDate(record.completedAt ?? record.decidedAt));

  return `  ${icon} ${c.dim(name)} ${c.dim(state)} ${cls} ${date}`;
}

const CLOSED_STATES = new Set(["completed", "dismissed", "outdated"]);
const OPEN_STATES = new Set(["accepted", "postponed"]);

export const statusCommand: CommandDefinition = {
  name: "status",
  description: "Show the current decision dashboard — open, pending, and recently closed.",
  async run(context) {
    const decisionRepoDir = resolve(context.cwd);

    let config;
    try {
      config = await readDecisionRepoConfig(decisionRepoDir);
    } catch {
      return {
        ok: false,
        summary: "No abel-ferreira.config.json found.",
        nextStep: "Run `abel-ferreira init` to set up a decision repo."
      };
    }

    // Read approved state (may not exist yet)
    let approvedSnapshot;
    try {
      approvedSnapshot = await readApprovedState(decisionRepoDir, config);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        throw err;
      }
      approvedSnapshot = null;
    }

    // Read derived state (may not exist yet)
    let derivedSnapshot: DerivedStateSnapshot | null;
    try {
      derivedSnapshot = await readDerivedState(decisionRepoDir, config);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        throw err;
      }
      derivedSnapshot = null;
    }

    // Build buckets from approved state
    const openRecords: ApprovedProposalRecord[] = [];
    const closedRecords: ApprovedProposalRecord[] = [];
    const approvedIds = new Set<string>();

    if (approvedSnapshot) {
      for (const record of approvedSnapshot.proposals) {
        approvedIds.add(record.proposalId);
        if (OPEN_STATES.has(record.state)) {
          openRecords.push(record);
        } else if (CLOSED_STATES.has(record.state)) {
          closedRecords.push(record);
        }
      }
    }

    // Sort open: accepted first, then postponed; within group, by repoName
    openRecords.sort((a, b) => {
      if (a.state !== b.state) {
        return a.state === "accepted" ? -1 : 1;
      }
      return a.repoName.localeCompare(b.repoName);
    });

    // Sort closed: most recently decided/completed first
    closedRecords.sort((a, b) => {
      const dateA = a.completedAt ?? a.decidedAt;
      const dateB = b.completedAt ?? b.decidedAt;
      return dateB.localeCompare(dateA);
    });

    const recentlyClosed = closedRecords.slice(0, 5);

    // Build pending from derived state — exclude proposals already in approved state
    const pendingRecs: Recommendation[] = [];
    if (derivedSnapshot) {
      for (const rec of (derivedSnapshot.recommendations ?? [])) {
        if (!approvedIds.has(rec.proposalId)) {
          pendingRecs.push(rec);
        }
      }
    }

    const totalOpen = openRecords.length;
    const totalPending = pendingRecs.length;
    const totalClosed = recentlyClosed.length;

    // If nothing at all, show orientative message
    if (totalOpen === 0 && totalPending === 0 && totalClosed === 0) {
      process.stdout.write(
        `\n  ${c.dim("No open decisions. Run")} abel-ferreira decide ${c.dim("to get proposals.")}\n\n`
      );
      return {
        ok: true,
        summary: "No open decisions. Run `abel-ferreira decide` to get proposals."
      };
    }

    const lines: string[] = [""];

    // ── Open decisions ──────────────────────────────────────────────────────
    if (totalOpen > 0) {
      lines.push(`  ${c.bold(`Open decisions (${totalOpen})`)}`);
      lines.push("");
      for (const record of openRecords) {
        lines.push(renderOpenRow(record));
      }
      lines.push("");
    }

    // ── Pending proposals ───────────────────────────────────────────────────
    if (totalPending > 0) {
      lines.push(`  ${c.bold(`Pending proposals (${totalPending})`)}`);
      lines.push("");
      for (const rec of pendingRecs) {
        lines.push(renderPendingRow(rec));
      }
      lines.push("");
    }

    // ── Recently closed ─────────────────────────────────────────────────────
    if (totalClosed > 0) {
      lines.push(`  ${c.bold(`Recently closed (${totalClosed})`)}`);
      lines.push("");
      for (const record of recentlyClosed) {
        lines.push(renderClosedRow(record));
      }
      lines.push("");
    }

    // If there are no open and no pending, append hint even though closed exist
    if (totalOpen === 0 && totalPending === 0) {
      lines.push(
        `  ${c.dim("No open decisions. Run")} abel-ferreira decide ${c.dim("to get proposals.")}`
      );
      lines.push("");
    }

    process.stdout.write(lines.join("\n") + "\n");

    const summaryParts: string[] = [];
    if (totalOpen > 0 || totalPending > 0) {
      summaryParts.push(`${totalOpen} open, ${totalPending} pending, ${totalClosed} closed`);
    } else {
      summaryParts.push("No open decisions. Run `abel-ferreira decide` to get proposals.");
    }

    return {
      ok: true,
      summary: summaryParts[0]
    };
  }
};
