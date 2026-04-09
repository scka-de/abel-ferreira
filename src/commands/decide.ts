import { relative, resolve } from "node:path";
import type { CommandDefinition } from "../contracts/types.ts";
import { hasDecisionRepoConfig, readDecisionRepoConfig } from "../lib/config.ts";
import { createDerivedState, persistDerivedState, readObservedState } from "../lib/decide.ts";

export const decideCommand: CommandDefinition = {
  name: "decide",
  description: "Rank projects and propose next tasks.",
  async run(context) {
    const requestedDir = context.args[0] ? resolve(context.cwd, context.args[0]) : context.cwd;

    try {
      const decisionRepoDir = (await hasDecisionRepoConfig(requestedDir)) ? requestedDir : context.cwd;
      const config = await readDecisionRepoConfig(decisionRepoDir);
      const observed = await readObservedState(decisionRepoDir, config);
      const derived = createDerivedState(observed);
      const snapshotPath = await persistDerivedState(decisionRepoDir, config, derived);
      const top = derived.recommendations[0];

      return {
        ok: true,
        summary: top
          ? `Ranked ${derived.recommendationCount} repos. Top focus: ${top.repoName}.`
          : "Ranked 0 repos. No observed repos available yet.",
        nextStep: top
          ? `Derived snapshot written to ${snapshotPath}. Top rationale: ${top.summary}`
          : "Run `machiavelli scan` after configuring at least one repo root."
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown decide error.";

      return {
        ok: false,
        summary: `Failed to derive recommendations: ${message}`,
        nextStep: `Verify ${(relative(process.cwd(), requestedDir) || ".")}/state/observed/current.json exists and contains observed repos.`
      };
    }
  }
};
