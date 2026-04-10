import type { CommandDefinition, ProposalState } from "../contracts/types.ts";
import { hasDecisionRepoConfig, readDecisionRepoConfig } from "../lib/config.ts";
import {
  applyProposalDecision,
  persistApprovedState,
  readApprovedState,
  readDerivedState
} from "../lib/approve.ts";
import { readObservedState } from "../lib/decide.ts";
import { execHook } from "../lib/hooks.ts";
import { isGhAvailable, isGhAuthenticated, ghNotConfiguredMessage } from "../lib/gh.ts";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export const taskCommand: CommandDefinition = {
  name: "task",
  description: "Record a decision on a task proposal (accept, dismiss, postpone, complete).",
  async run(context) {
    const proposalId = context.args[0];

    if (!proposalId) {
      return {
        ok: false,
        summary: "Missing proposal ID.",
        nextStep: "Usage: `abel-ferreira task <id> --accept|--dismiss|--postpone <date>|--complete [--remote]`"
      };
    }

    const hasAccept = context.args.includes("--accept");
    const hasDismiss = context.args.includes("--dismiss");
    const hasComplete = context.args.includes("--complete");
    const postponeIdx = context.args.indexOf("--postpone");
    const hasPostpone = postponeIdx !== -1;
    const postponeDate = hasPostpone ? context.args[postponeIdx + 1] : undefined;
    const hasRemote = context.args.includes("--remote");

    // Determine the decision
    let decision: string | undefined;
    let expiresAt: string | undefined;

    if (hasAccept) {
      decision = "accepted";
    } else if (hasDismiss) {
      decision = "dismissed";
    } else if (hasComplete) {
      decision = "completed";
    } else if (hasPostpone) {
      decision = "postponed";
      expiresAt = postponeDate;
    }

    if (!decision) {
      return {
        ok: false,
        summary: "No action flag provided.",
        nextStep: "Use one of: --accept, --dismiss, --postpone <date>, --complete"
      };
    }

    if (hasPostpone && !postponeDate) {
      return {
        ok: false,
        summary: "--postpone requires a date value.",
        nextStep: "Provide a valid ISO date string, e.g. --postpone 2026-06-01"
      };
    }

    try {
      const decisionRepoDir = (await hasDecisionRepoConfig(context.cwd)) ? context.cwd : context.cwd;
      const config = await readDecisionRepoConfig(decisionRepoDir);
      const derived = await readDerivedState(decisionRepoDir, config);
      const approved = await readApprovedState(decisionRepoDir, config);
      const nextApproved = applyProposalDecision(approved, derived, proposalId, decision as ProposalState, {
        expiresAt
      });
      const snapshotPath = await persistApprovedState(decisionRepoDir, config, nextApproved);

      let hookNote = "";
      if (decision === "accepted" && config.hooks?.onApprove) {
        const recommendation = derived.recommendations.find((r) => r.proposalId === proposalId);
        if (!recommendation) {
          hookNote = " Warning: hook skipped — proposal not found in derived state.";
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
                nextStep: `The state snapshot was written. Fix the hook and re-run it manually.`
              };
            }
          }
        }
      }

      // Handle --remote for accepted proposals
      let remoteNote = "";
      if (hasRemote && decision === "accepted") {
        const ghAvailable = await isGhAvailable();
        const ghAuthed = ghAvailable ? await isGhAuthenticated() : false;

        if (!ghAvailable || !ghAuthed) {
          return {
            ok: false,
            summary: ghNotConfiguredMessage("create a GitHub issue"),
            nextStep: "Install and authenticate gh, then re-run with --remote."
          };
        }

        // gh is available and authenticated — create GitHub issue
        const recommendation = derived.recommendations.find((r) => r.proposalId === proposalId);
        if (recommendation) {
          try {
            await execFileAsync("gh", [
              "issue", "create",
              "--title", recommendation.proposalTitle,
              "--body", recommendation.summary
            ], { cwd: decisionRepoDir });
            remoteNote = " GitHub issue created.";
          } catch (ghError) {
            const msg = ghError instanceof Error ? ghError.message : "unknown error";
            remoteNote = ` Warning: could not create GitHub issue: ${msg}`;
          }
        }
      }

      const expiryNote = expiresAt ? ` Expires at ${expiresAt}.` : "";
      return {
        ok: true,
        summary: `Recorded proposal ${proposalId} as ${decision}.${expiryNote}${hookNote}${remoteNote}`,
        nextStep: `Snapshot written to ${snapshotPath}.`
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown task error.";

      return {
        ok: false,
        summary: `Failed to record task decision: ${message}`,
        nextStep: `Verify state/derived/current.json exists and contains the proposal id.`
      };
    }
  }
};
