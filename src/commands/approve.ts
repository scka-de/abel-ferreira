import { relative, resolve } from "node:path";
import type { CommandDefinition } from "../contracts/types.ts";
import { hasDecisionRepoConfig, readDecisionRepoConfig } from "../lib/config.ts";
import {
  applyProposalDecision,
  isDecisionState,
  persistApprovedState,
  readApprovedState,
  readDerivedState
} from "../lib/approve.ts";
import { readObservedState } from "../lib/decide.ts";
import { execHook } from "../lib/hooks.ts";

export const approveCommand: CommandDefinition = {
  name: "approve",
  description: "Record explicit decisions on task proposals.",
  async run(context) {
    const requestedDir = context.args[0] ? resolve(context.cwd, context.args[0]) : context.cwd;
    const proposalId = context.args[1];
    const decision = context.args[2];
    const expiresFlag = context.args.indexOf("--expires");
    const expiresAt = expiresFlag !== -1 ? context.args[expiresFlag + 1] : undefined;

    if (!proposalId || !decision) {
      return {
        ok: false,
        summary: "Missing approval arguments.",
        nextStep:
          "Usage: `abel-ferreira approve <decision-repo> <proposal-id> <accepted|completed|dismissed|postponed|outdated|refined>` — add `--expires <ISO date>` for postponed proposals"
      };
    }

    if (!isDecisionState(decision)) {
      return {
        ok: false,
        summary: `Unknown proposal state: ${decision}`,
        nextStep:
          "Use one of: accepted, completed, dismissed, postponed, outdated, refined."
      };
    }

    if (expiresFlag !== -1 && !expiresAt) {
      return {
        ok: false,
        summary: "--expires requires a date value.",
        nextStep: "Provide a valid ISO date string, e.g. --expires 2026-05-01"
      };
    }

    if (expiresAt && decision !== "postponed") {
      return {
        ok: false,
        summary: `--expires is only valid for postponed proposals, not ${decision}.`,
        nextStep: "Use --expires only when the decision is 'postponed'."
      };
    }

    if (expiresAt && Number.isNaN(new Date(expiresAt).getTime())) {
      return {
        ok: false,
        summary: `Invalid expiry date: ${expiresAt}`,
        nextStep: "Provide a valid ISO date string, e.g. --expires 2026-05-01"
      };
    }

    try {
      const decisionRepoDir = (await hasDecisionRepoConfig(requestedDir)) ? requestedDir : context.cwd;
      const config = await readDecisionRepoConfig(decisionRepoDir);
      const derived = await readDerivedState(decisionRepoDir, config);
      const approved = await readApprovedState(decisionRepoDir, config);
      const nextApproved = applyProposalDecision(approved, derived, proposalId, decision, {
        expiresAt
      });
      const snapshotPath = await persistApprovedState(decisionRepoDir, config, nextApproved);

      let hookNote = "";
      if (decision === "accepted" && config.hooks?.onApprove) {
        const recommendation = derived.recommendations.find((r) => r.proposalId === proposalId);
        if (!recommendation) {
          hookNote = " Warning: hook skipped — proposal not found in derived state. Run `abel-ferreira decide` first.";
        } else {
          const observed = await readObservedState(decisionRepoDir, config);
          const repo = observed.repos.find((r) => r.id === recommendation.repoId);
          if (!repo) {
            hookNote = ` Warning: hook skipped — repo ${recommendation.repoId} not found in observed state.`;
          } else {
            const hookCtx = {
              repoName: repo.name,
              repoPath: repo.root,
              title: recommendation.proposalTitle,
              proposalClass: recommendation.proposalClass,
              whyNow: recommendation.whyNow.join(". ")
            };
            try {
              await execHook(config.hooks.onApprove, hookCtx);
              hookNote = " Hook ran successfully.";
            } catch (hookError) {
              const msg = hookError instanceof Error ? hookError.message : "unknown error";
              return {
                ok: false,
                summary: `Proposal ${proposalId} recorded as ${decision}, but the onApprove hook failed: ${msg}`,
                nextStep: `The state snapshot was written. Fix the hook and re-run it manually, or remove it from config.hooks.onApprove.`
              };
            }
          }
        }
      }

      const expiryNote = expiresAt ? ` Expires at ${expiresAt}.` : "";
      return {
        ok: true,
        summary: `Recorded proposal ${proposalId} as ${decision}.${expiryNote}${hookNote}`,
        nextStep: `Approved snapshot written to ${snapshotPath}.`
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown approve error.";

      return {
        ok: false,
        summary: `Failed to record approval: ${message}`,
        nextStep: `Verify ${(relative(process.cwd(), requestedDir) || ".")}/state/derived/current.json exists and contains the proposal id.`
      };
    }
  }
};
