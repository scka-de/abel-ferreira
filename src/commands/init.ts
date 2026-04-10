import { join, resolve } from "node:path";
import type { CommandDefinition } from "../contracts/types.ts";
import { createDecisionRepo, getInitCommitWarning } from "../lib/init.ts";

export const initCommand: CommandDefinition = {
  name: "init",
  description: "Create a decision repo scaffold.",
  async run(context) {
    const targetDir = resolve(context.cwd, context.args[0] ?? ".");

    // Parse --repos <path> flag
    const reposFlag = context.args.indexOf("--repos");
    const roots: string[] = reposFlag !== -1 && context.args[reposFlag + 1]
      ? [context.args[reposFlag + 1]]
      : [];

    try {
      const createdDir = await createDecisionRepo(targetDir, { roots });
      const commitWarning = getInitCommitWarning();
      const summaryParts = [`Created abel-ferreira decision repo scaffold at ${createdDir}.`];
      if (commitWarning) summaryParts.push(commitWarning);

      return {
        ok: true,
        summary: summaryParts.join(" "),
        nextStep: roots.length > 0
          ? `Roots configured. Run \`abel-ferreira scan\` to scan repos.`
          : `Add repo roots to ${join(createdDir, "abel-ferreira.config.json")} and run \`abel-ferreira scan\`.`
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown init error.";

      return {
        ok: false,
        summary: `Failed to initialize decision repo: ${message}`,
        nextStep: "Use a new directory or an existing empty directory."
      };
    }
  },
};
