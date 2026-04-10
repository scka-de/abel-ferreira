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
      const derived = createDerivedState(observed, config);
      const snapshotPath = await persistDerivedState(decisionRepoDir, config, derived);
      const top = derived.recommendations[0];
      const topContext = derived.topFocusContext;
      const topLabel =
        top?.decisionState === "focus-now"
          ? `Top focus: ${top.repoName}.`
          : top
            ? `Top candidate: ${top.repoName} (${top.decisionState}).`
            : "No observed repos available yet.";
      const whyNow = topContext?.whyNow[0] ? ` Why now: ${topContext.whyNow[0]}.` : "";
      const whyNotNext = topContext?.whyNotNext.length
        ? ` Why not next: ${topContext.whyNotNext
            .map((alternative) => `${alternative.repoName} (${alternative.summary})`)
            .join("; ")}.`
        : "";

      return {
        ok: true,
        summary: `Ranked ${derived.recommendationCount} repos. ${topLabel}${whyNow}${whyNotNext}`,
        nextStep: top
          ? `Derived snapshot written to ${snapshotPath}. Proposal: ${top.proposalTitle}`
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
