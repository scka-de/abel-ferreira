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

export const approveCommand: CommandDefinition = {
  name: "approve",
  description: "Record explicit decisions on task proposals.",
  async run(context) {
    const requestedDir = context.args[0] ? resolve(context.cwd, context.args[0]) : context.cwd;
    const proposalId = context.args[1];
    const decision = context.args[2];

    if (!proposalId || !decision) {
      return {
        ok: false,
        summary: "Missing approval arguments.",
        nextStep:
          "Usage: `machiavelli approve <decision-repo> <proposal-id> <accepted|dismissed|postponed|outdated|refined>`"
      };
    }

    if (!isDecisionState(decision)) {
      return {
        ok: false,
        summary: `Unknown proposal state: ${decision}`,
        nextStep:
          "Use one of: accepted, dismissed, postponed, outdated, refined."
      };
    }

    try {
      const decisionRepoDir = (await hasDecisionRepoConfig(requestedDir)) ? requestedDir : context.cwd;
      const config = await readDecisionRepoConfig(decisionRepoDir);
      const derived = await readDerivedState(decisionRepoDir, config);
      const approved = await readApprovedState(decisionRepoDir, config);
      const nextApproved = applyProposalDecision(approved, derived, proposalId, decision);
      const snapshotPath = await persistApprovedState(decisionRepoDir, config, nextApproved);

      return {
        ok: true,
        summary: `Recorded proposal ${proposalId} as ${decision}.`,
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
