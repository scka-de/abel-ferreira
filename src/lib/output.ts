import type { CommandDefinition } from "../contracts/types.ts";

// ── ANSI color helpers ─────────────────────────────────────────────────────

const isTTY = process.stdout.isTTY && !process.env.NO_COLOR;

const c = {
  reset:  (s: string) => isTTY ? `\x1b[0m${s}\x1b[0m` : s,
  bold:   (s: string) => isTTY ? `\x1b[1m${s}\x1b[0m` : s,
  dim:    (s: string) => isTTY ? `\x1b[2m${s}\x1b[0m` : s,
  green:  (s: string) => isTTY ? `\x1b[32m${s}\x1b[0m` : s,
  red:    (s: string) => isTTY ? `\x1b[31m${s}\x1b[0m` : s,
  yellow: (s: string) => isTTY ? `\x1b[33m${s}\x1b[0m` : s,
  cyan:   (s: string) => isTTY ? `\x1b[36m${s}\x1b[0m` : s,
  blue:   (s: string) => isTTY ? `\x1b[34m${s}\x1b[0m` : s,
};

// ── help screen ────────────────────────────────────────────────────────────

export function formatHelp(commands: readonly CommandDefinition[]): string {
  const lines: string[] = [
    "",
    `  ${c.bold("abel-ferreira")}  ${c.dim("Portfolio intelligence for builders.")}`,
    "",
    `  ${c.cyan("Usage")}`,
    `    abel-ferreira ${c.dim("<command>")} ${c.dim("[args]")}`,
    "",
    `  ${c.cyan("Commands")}`,
  ];

  for (const command of commands) {
    lines.push(`    ${c.bold(command.name.padEnd(10))}${c.dim(command.description)}`);
  }

  lines.push("");
  lines.push(`  ${c.dim("Run")} abel-ferreira <command> --help ${c.dim("for details.")}`);
  lines.push("");

  return lines.join("\n");
}

// ── result formatting ──────────────────────────────────────────────────────

export function formatResult(summary: string, nextStep?: string, ok = true): string {
  const icon = ok ? c.green("✓") : c.red("✗");
  const lines: string[] = [`${icon} ${ok ? c.bold(summary) : c.red(summary)}`];

  if (nextStep) {
    lines.push("");
    for (const part of nextStep.split(". ").filter(Boolean)) {
      lines.push(`  ${c.dim(part.endsWith(".") ? part : part + ".")}`);
    }
  }

  return lines.join("\n");
}

// ── decide-specific rich output ────────────────────────────────────────────

interface DecideDisplayContext {
  repoCount: number;
  topFocus: string | null;
  decisionState: string | null;
  whyNow: string | null;
  whyNotNext: string | null;
  suppressedCount: number;
  lowConfidenceCount: number;
  proposal: string | null;
  snapshotPath: string;
  isTopSuppressed: boolean;
  suppressedReason: string | null;
}

export function formatDecideResult(ctx: DecideDisplayContext): string {
  const lines: string[] = [
    `${c.green("✓")} ${c.bold(`Ranked ${ctx.repoCount} repo${ctx.repoCount === 1 ? "" : "s"}`)}`,
    ""
  ];

  if (ctx.topFocus) {
    const focusLabel =
      ctx.decisionState === "focus-now"
        ? c.green("▶ Focus now")
        : c.yellow("▶ Candidate");

    lines.push(`  ${focusLabel}  ${c.bold(ctx.topFocus)}`);

    if (ctx.isTopSuppressed && ctx.suppressedReason) {
      lines.push(`  ${c.dim("Held by")}      open ${ctx.suppressedReason} proposal`);
    } else {
      if (ctx.whyNow) {
        lines.push(`  ${c.dim("Why now")}      ${ctx.whyNow}`);
      }
      if (ctx.whyNotNext) {
        lines.push(`  ${c.dim("Not next")}     ${ctx.whyNotNext}`);
      }
      if (ctx.proposal) {
        lines.push(`  ${c.dim("Task")}         ${c.cyan(ctx.proposal)}`);
      }
    }
  } else {
    lines.push(`  ${c.yellow("No repos available.")} Run ${c.bold("abel-ferreira scan")} first.`);
  }

  const notes: string[] = [];
  if (ctx.suppressedCount > 0) {
    notes.push(`${ctx.suppressedCount} suppressed by open decisions`);
  }
  if (ctx.lowConfidenceCount > 0) {
    notes.push(`${ctx.lowConfidenceCount} low-confidence — add context in abel-ferreira.config.json`);
  }
  if (notes.length > 0) {
    lines.push("");
    lines.push(`  ${c.dim(notes.join(" · "))}`);
  }

  lines.push("");
  lines.push(`  ${c.dim(`Snapshot → ${ctx.snapshotPath}`)}`);

  return lines.join("\n");
}
