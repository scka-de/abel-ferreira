import { relative, resolve } from "node:path";
import type { CommandDefinition } from "../contracts/types.ts";
import { hasDecisionRepoConfig, readDecisionRepoConfig } from "../lib/config.ts";
import { collectObservedState, persistObservedState } from "../lib/scan.ts";

export const scanCommand: CommandDefinition = {
  name: "scan",
  description: "Collect observed state from configured repos.",
  async run(context) {
    const requestedDir = context.args[0] ? resolve(context.cwd, context.args[0]) : context.cwd;

    try {
      const decisionRepoDir = (await hasDecisionRepoConfig(requestedDir)) ? requestedDir : context.cwd;
      const config = await readDecisionRepoConfig(decisionRepoDir);
      const snapshot = await collectObservedState(decisionRepoDir, config);
      const snapshotPath = await persistObservedState(decisionRepoDir, config, snapshot);

      return {
        ok: true,
        summary: `Scanned ${snapshot.repoCount} repos and updated observed state.`,
        nextStep: `Observed snapshot written to ${snapshotPath}. Run \`abel-ferreira decide\` next.`
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown scan error.";

      return {
        ok: false,
        summary: `Failed to scan observed state: ${message}`,
        nextStep: `Run \`abel-ferreira init\` first or verify ${(relative(process.cwd(), requestedDir) || ".")}/abel-ferreira.config.json.`
      };
    }
  }
};
