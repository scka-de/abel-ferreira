import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join, relative } from "node:path";
import type {
  ApprovedProposalRecord,
  ApprovedStateSnapshot,
  DecisionRepoConfig,
  DerivedStateSnapshot,
  ProposalState
} from "../contracts/types.ts";

const DECISION_STATES: readonly ProposalState[] = [
  "accepted",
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
    proposals: parsed.proposals as ApprovedProposalRecord[]
  };
}

export function createProposalId(repoId: string, title: string): string {
  return createHash("sha1").update(`${repoId}:${title}`).digest("hex").slice(0, 12);
}

export function applyProposalDecision(
  current: ApprovedStateSnapshot,
  derived: DerivedStateSnapshot,
  proposalId: string,
  state: ProposalState
): ApprovedStateSnapshot {
  const recommendation = derived.recommendations.find((entry) => entry.proposalId === proposalId);

  if (!recommendation) {
    throw new Error(`Unknown proposal id: ${proposalId}`);
  }

  const now = new Date().toISOString();
  const record: ApprovedProposalRecord = {
    proposalId,
    repoId: recommendation.repoId,
    repoName: recommendation.repoName,
    title: recommendation.proposalTitle,
    state,
    decidedAt: now,
    rationale: recommendation.summary
  };

  const proposals = [
    ...current.proposals.filter((entry) => entry.proposalId !== proposalId),
    record
  ].sort((left, right) => left.repoName.localeCompare(right.repoName));

  return {
    version: 1,
    generatedAt: now,
    proposalCount: proposals.length,
    proposals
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
