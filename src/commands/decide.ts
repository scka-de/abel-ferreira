import { relative, resolve } from "node:path";
import type { CommandDefinition } from "../contracts/types.ts";
import { hasDecisionRepoConfig, readDecisionRepoConfig } from "../lib/config.ts";
import { createDerivedState, persistDerivedState, readObservedState } from "../lib/decide.ts";
import {
  normalizeApprovedState,
  persistApprovedState,
  readApprovedState
} from "../lib/approve.ts";
import { autoAgeProposals } from "../lib/proposal.ts";
import { formatDecideResult } from "../lib/output.ts";

export const decideCommand: CommandDefinition = {
  name: "decide",
  description: "Rank projects and propose next tasks.",
  async run(context) {
    const requestedDir = context.args[0] ? resolve(context.cwd, context.args[0]) : context.cwd;

    try {
      const decisionRepoDir = (await hasDecisionRepoConfig(requestedDir)) ? requestedDir : context.cwd;
      const config = await readDecisionRepoConfig(decisionRepoDir);
      const observed = await readObservedState(decisionRepoDir, config);

      let approved = await readApprovedState(decisionRepoDir, config).catch(() =>
        normalizeApprovedState({})
      );

      // Auto-age proposals for repos that no longer appear in observed state.
      // Derive first so that if derivation fails, the approved store is left untouched.
      const { snapshot: agedApproved, agedCount } = autoAgeProposals(approved, observed, new Date());
      if (agedCount > 0) {
        approved = agedApproved;
      }

      const derived = createDerivedState(observed, config, approved);
      const snapshotPath = await persistDerivedState(decisionRepoDir, config, derived);

      if (agedCount > 0) {
        await persistApprovedState(decisionRepoDir, config, agedApproved);
      }
      const top = derived.recommendations[0];
      const topContext = derived.topFocusContext;
      const suppressedCount = derived.suppressedProposals.length;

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
      const suppressedNote =
        suppressedCount > 0
          ? ` ${suppressedCount} proposal${suppressedCount === 1 ? "" : "s"} suppressed by open decisions.`
          : "";

      const lowConfidenceCount = derived.recommendations.filter(
        (r) => r.confidenceLevel === "low"
      ).length;
      const confidenceNote =
        lowConfidenceCount > 0
          ? ` ${lowConfidenceCount} repo${lowConfidenceCount === 1 ? "" : "s"} have low-confidence signals — add context in abel-ferreira.config.json to improve ranking.`
          : "";

      const proposal = top && !top.suppressionStatus?.isSuppressed ? top.proposalTitle : null;

      // Rich CLI output (printed separately from the structured summary)
      if (process.stdout.isTTY) {
        console.log(formatDecideResult({
          repoCount: derived.recommendationCount,
          topFocus: top?.repoName ?? null,
          decisionState: top?.decisionState ?? null,
          whyNow: topContext?.whyNow[0] ?? null,
          whyNotNext: topContext?.whyNotNext.length
            ? topContext.whyNotNext.map((a) => `${a.repoName} (${a.summary})`).join(", ")
            : null,
          suppressedCount,
          lowConfidenceCount,
          proposal,
          snapshotPath,
          isTopSuppressed: top?.suppressionStatus?.isSuppressed === true,
          suppressedReason: top?.suppressionStatus?.reason ?? null
        }));
      }

      return {
        ok: true,
        summary: `Ranked ${derived.recommendationCount} repos. ${topLabel}${whyNow}${whyNotNext}${suppressedNote}${confidenceNote}`,
        nextStep: proposal ? `Proposal: ${proposal}` : top
          ? `${top.repoName} has an open ${top.suppressionStatus?.reason} proposal — run \`abel-ferreira task <proposal-id> --complete\` or \`abel-ferreira task <proposal-id> --dismiss\` first.`
          : "Run `abel-ferreira scan` after configuring at least one repo root."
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
