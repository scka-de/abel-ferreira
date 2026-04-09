import type { CommandDefinition } from "../contracts/types.ts";

export function formatHelp(commands: readonly CommandDefinition[]): string {
  const lines = [
    "Machiavelli",
    "",
    "Portfolio intelligence for builders.",
    "",
    "Usage:",
    "  machiavelli <command>",
    "",
    "Commands:"
  ];

  for (const command of commands) {
    lines.push(`  ${command.name.padEnd(8)} ${command.description}`);
  }

  return lines.join("\n");
}

export function formatResult(summary: string, nextStep?: string): string {
  if (!nextStep) {
    return summary;
  }

  return `${summary}\n\nNext: ${nextStep}`;
}

