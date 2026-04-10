import { readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import type {
  ApprovedProposalRecord,
  ApprovedStateSnapshot,
  DecisionRepoConfig,
  DerivedStateSnapshot,
  ProposalState
} from "../contracts/types.ts";
import { isActiveState, isTerminalState, normalizeProposalRecord } from "./proposal.ts";

const DECISION_STATES: readonly ProposalState[] = [
  "accepted",
  "completed",
  "dismissed",
  "postponed",
  "outdated",
  "refined"
] as const;

export function isDecisionState(value: string): value is ProposalState {
  return DECISION_STATES.includes(value as ProposalState);
}

export async function readDerivedState(
  decisionRepoDir: string,
  config: DecisionRepoConfig
): Promise<DerivedStateSnapshot> {
  const raw = await readFile(join(decisionRepoDir, config.paths.derivedCurrent), "utf8");
  return JSON.parse(raw) as DerivedStateSnapshot;
}

export async function readApprovedState(
  decisionRepoDir: string,
  config: DecisionRepoConfig
): Promise<ApprovedStateSnapshot> {
  const raw = await readFile(join(decisionRepoDir, config.paths.approvedCurrent), "utf8");
  return normalizeApprovedState(JSON.parse(raw) as Partial<ApprovedStateSnapshot>);
}

export function normalizeApprovedState(
  parsed: Partial<ApprovedStateSnapshot>
): ApprovedStateSnapshot {
  if (!parsed.version || !Array.isArray(parsed.proposals)) {
    return {
      version: 1,
      generatedAt: new Date(0).toISOString(),
      proposalCount: 0,
      proposals: []
    };
  }

  return {
    version: 1,
    generatedAt: parsed.generatedAt ?? new Date(0).toISOString(),
    proposalCount: parsed.proposals.length,
    proposals: parsed.proposals.map((record) =>
      normalizeProposalRecord(record as Partial<ApprovedProposalRecord>)
    )
  };
}

export function applyProposalDecision(
  current: ApprovedStateSnapshot,
  derived: DerivedStateSnapshot,
  proposalId: string,
  state: ProposalState,
  options: { expiresAt?: string } = {}
): ApprovedStateSnapshot {
  const recommendation = derived.recommendations.find((entry) => entry.proposalId === proposalId);

  if (!recommendation) {
    throw new Error(`Unknown proposal id: ${proposalId}`);
  }

  const now = new Date().toISOString();
  const existing = current.proposals.find((entry) => entry.proposalId === proposalId);

  // Guard: cannot re-accept an already-open proposal without completing it first
  if (state === "accepted" && existing && isActiveState(existing.state)) {
    throw new Error(
      `Proposal ${proposalId} is already ${existing.state}. Complete or dismiss it before re-accepting.`
    );
  }

  const isTerminal = isTerminalState(state);

  const record: ApprovedProposalRecord = {
    proposalId,
    repoId: recommendation.repoId,
    repoName: recommendation.repoName,
    title: recommendation.proposalTitle,
    proposalClass: recommendation.proposalClass,
    state,
    decidedAt: now,
    rationale: recommendation.summary,
    expiresAt: state === "postponed" ? options.expiresAt : undefined,
    completedAt: isTerminal ? now : undefined,
    supersededBy: undefined
  };

  const nextProposals = [
    ...current.proposals.filter((entry) => entry.proposalId !== proposalId),
    record
  ].sort((left, right) => left.repoName.localeCompare(right.repoName));

  return {
    version: 1,
    generatedAt: now,
    proposalCount: nextProposals.length,
    proposals: nextProposals
  };
}

export async function persistApprovedState(
  decisionRepoDir: string,
  config: DecisionRepoConfig,
  snapshot: ApprovedStateSnapshot
): Promise<string> {
  const timestamp = snapshot.generatedAt.replaceAll(":", "-");
  const currentPath = join(decisionRepoDir, config.paths.approvedCurrent);
  const snapshotPath = join(
    decisionRepoDir,
    config.paths.snapshotsDir,
    "approved",
    `${timestamp}.json`
  );

  const payload = JSON.stringify(snapshot, null, 2) + "\n";

  await writeFile(currentPath, payload, "utf8");
  await writeFile(snapshotPath, payload, "utf8");

  return relative(decisionRepoDir, snapshotPath);
}
