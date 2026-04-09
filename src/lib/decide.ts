import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join, relative } from "node:path";
import type {
  DecisionRepoConfig,
  DerivedStateSnapshot,
  ObservedRepo,
  ObservedStateSnapshot,
  Recommendation
} from "../contracts/types.ts";

function createProposalId(repoId: string, key: string): string {
  return createHash("sha1").update(`${repoId}:${key}`).digest("hex").slice(0, 12);
}

function daysSince(isoDate: string | null, now: Date): number | null {
  if (!isoDate) {
    return null;
  }

  const timestamp = new Date(isoDate).getTime();
  return Math.floor((now.getTime() - timestamp) / (1000 * 60 * 60 * 24));
}

function classifyStaleness(recencyDays: number | null): "unknown" | "fresh" | "aging" | "stale" {
  if (recencyDays === null) {
    return "unknown";
  }

  if (recencyDays <= 7) {
    return "fresh";
  }

  if (recencyDays <= 30) {
    return "aging";
  }

  return "stale";
}

function classifyBranchDrift(branchCount: number): "none" | "moderate" | "high" {
  if (branchCount <= 1) {
    return "none";
  }

  if (branchCount <= 3) {
    return "moderate";
  }

  return "high";
}

function computeScore(repo: ObservedRepo, now: Date): number {
  const recencyDays = daysSince(repo.lastCommitAt, now);
  const staleness = classifyStaleness(recencyDays);
  const branchDrift = classifyBranchDrift(repo.branchCount);
  const recencyBoost =
    staleness === "fresh" ? 24 : staleness === "aging" ? 12 : staleness === "stale" ? 2 : 0;
  const dirtyBoost = repo.isDirty ? 18 : 0;
  const activeBranchBoost =
    branchDrift === "high" ? 12 : branchDrift === "moderate" ? 8 : repo.branchCount * 2;
  const taskSignalBoost = repo.todoCount * 8 + repo.fixmeCount * 12;
  const guidanceBoost = repo.hasClaude ? 4 : 0;
  const projectTypeBoost = repo.projectType === "unknown" ? 0 : 2;
  const stalePenalty = staleness === "stale" && !repo.isDirty && repo.todoCount === 0 ? -6 : 0;

  return (
    recencyBoost +
    dirtyBoost +
    taskSignalBoost +
    activeBranchBoost +
    guidanceBoost +
    projectTypeBoost +
    stalePenalty +
    (repo.hasReadme ? 2 : 0)
  );
}

function classifyMomentum(repo: ObservedRepo, now: Date): "active" | "warming" | "cold" {
  const recencyDays = daysSince(repo.lastCommitAt, now);

  if (repo.isDirty || (recencyDays !== null && recencyDays <= 7)) {
    return "active";
  }

  if (
    (recencyDays !== null && recencyDays <= 30) ||
    repo.todoCount > 0 ||
    repo.fixmeCount > 0 ||
    repo.branchCount > 1
  ) {
    return "warming";
  }

  return "cold";
}

function createSummary(repo: ObservedRepo, now: Date): string {
  const parts: string[] = [];
  const recencyDays = daysSince(repo.lastCommitAt, now);
  const staleness = classifyStaleness(recencyDays);
  const branchDrift = classifyBranchDrift(repo.branchCount);

  if (recencyDays === null) {
    parts.push("no commits detected");
  } else if (recencyDays === 0) {
    parts.push("touched today");
  } else {
    parts.push(`last commit ${recencyDays} day${recencyDays === 1 ? "" : "s"} ago`);
  }

  if (repo.isDirty) {
    parts.push("working tree has uncommitted changes");
  }

  if (repo.fixmeCount > 0) {
    parts.push(`${repo.fixmeCount} FIXME marker${repo.fixmeCount === 1 ? "" : "s"}`);
  }

  if (repo.todoCount > 0) {
    parts.push(`${repo.todoCount} TODO marker${repo.todoCount === 1 ? "" : "s"}`);
  }

  parts.push(`${repo.branchCount} branch${repo.branchCount === 1 ? "" : "es"}`);

  if (branchDrift === "high") {
    parts.push("high branch drift");
  } else if (branchDrift === "moderate") {
    parts.push("branch drift building");
  }

  if (staleness === "stale") {
    parts.push("attention has gone cold");
  }

  if (repo.projectType !== "unknown") {
    parts.push(`${repo.projectType} repo`);
  }

  return parts.join(" + ");
}

function createProposalTitle(repo: ObservedRepo, now: Date): string {
  const recencyDays = daysSince(repo.lastCommitAt, now);
  const staleness = classifyStaleness(recencyDays);
  const branchDrift = classifyBranchDrift(repo.branchCount);
  const typeLabel = repo.projectType === "unknown" ? "repo" : `${repo.projectType} repo`;

  if (repo.isDirty && repo.fixmeCount > 0) {
    return "Stabilize the in-flight changes and clear the live FIXME";
  }

  if (repo.isDirty && branchDrift === "high") {
    return "Stabilize the in-flight work before branch drift locks in competing directions";
  }

  if (repo.isDirty && repo.todoCount > 0) {
    return "Turn the in-flight changes into a clean checkpoint and pull one TODO into scope";
  }

  if (repo.isDirty) {
    return `Turn the current ${typeLabel} working tree into a clean checkpoint`;
  }

  if (staleness === "stale" && repo.fixmeCount > 0) {
    return "Re-open the repo by clearing the FIXME that blocks a clean restart";
  }

  if (staleness === "stale" && repo.todoCount > 0) {
    return "Re-open the repo by choosing one TODO that gets momentum back";
  }

  if (repo.fixmeCount > 0) {
    return "Resolve the highest-signal FIXME before it hardens into debt";
  }

  if (repo.todoCount > 0 && repo.hasClaude) {
    return "Turn the strongest TODO into an execution-ready task";
  }

  if (repo.todoCount > 0) {
    return "Convert the highest-leverage TODO into the next explicit task";
  }

  if (staleness === "stale" && branchDrift === "high") {
    return "Re-open the repo by collapsing stale branch drift into one restart path";
  }

  if (branchDrift === "high") {
    return "Collapse branch drift before the repo splits into parallel bets";
  }

  if (branchDrift === "moderate") {
    return "Review branch drift and collapse competing lines of work";
  }

  if (staleness === "stale") {
    return `Re-open the ${typeLabel} with a concrete restart task`;
  }

  return `Review the ${typeLabel} state and define the next concrete task`;
}

function createProposalKey(repo: ObservedRepo, now: Date): string {
  const recencyDays = daysSince(repo.lastCommitAt, now);
  const staleness = classifyStaleness(recencyDays);
  const branchDrift = classifyBranchDrift(repo.branchCount);

  if (repo.isDirty && repo.fixmeCount > 0) {
    return "dirty-fixme";
  }

  if (repo.isDirty && branchDrift === "high") {
    return "dirty-high-drift";
  }

  if (repo.isDirty && repo.todoCount > 0) {
    return "dirty-todo";
  }

  if (repo.isDirty) {
    return "dirty-checkpoint";
  }

  if (staleness === "stale" && repo.fixmeCount > 0) {
    return "stale-fixme";
  }

  if (staleness === "stale" && repo.todoCount > 0) {
    return "stale-todo";
  }

  if (repo.fixmeCount > 0) {
    return "fixme";
  }

  if (repo.todoCount > 0 && repo.hasClaude) {
    return "todo-guided";
  }

  if (repo.todoCount > 0) {
    return "todo";
  }

  if (staleness === "stale" && branchDrift === "high") {
    return "stale-high-drift";
  }

  if (branchDrift === "high") {
    return "high-drift";
  }

  if (branchDrift === "moderate") {
    return "moderate-drift";
  }

  if (staleness === "stale") {
    return "restart";
  }

  return "review";
}

function createEvidenceItems(
  repo: ObservedRepo,
  now: Date,
  momentum: Recommendation["momentum"]
): Recommendation["evidence"]["items"] {
  const recencyDays = daysSince(repo.lastCommitAt, now);
  const staleness = classifyStaleness(recencyDays);
  const branchDrift = classifyBranchDrift(repo.branchCount);
  const items: Recommendation["evidence"]["items"] = [
    {
      type: "last_commit",
      source: "observed.repos.lastCommitAt",
      value: repo.lastCommitAt ?? "none",
      confidence: 1
    },
    {
      type: "branch_count",
      source: "observed.repos.branchCount",
      value: String(repo.branchCount),
      confidence: 1
    }
  ];

  if (branchDrift !== "none") {
    items.push({
      type: "branch_drift",
      source: "derived.recommendations.branchDrift",
      value: branchDrift,
      confidence: 0.9
    });
  }

  if (repo.isDirty) {
    items.push({
      type: "working_tree",
      source: "observed.repos.isDirty",
      value: "dirty",
      confidence: 1
    });
  }

  if (repo.todoCount > 0) {
    items.push({
      type: "todo_count",
      source: "observed.repos.todoCount",
      value: String(repo.todoCount),
      confidence: 1
    });
  }

  if (repo.fixmeCount > 0) {
    items.push({
      type: "fixme_count",
      source: "observed.repos.fixmeCount",
      value: String(repo.fixmeCount),
      confidence: 1
    });
  }

  if (repo.hasClaude) {
    items.push({
      type: "guidance_file",
      source: "observed.repos.hasClaude",
      value: "CLAUDE.md present",
      confidence: 0.9
    });
  }

  if (repo.projectType !== "unknown") {
    items.push({
      type: "project_type",
      source: "observed.repos.projectType",
      value: repo.projectType,
      confidence: 0.95
    });
  }

  if (staleness !== "unknown") {
    items.push({
      type: "staleness",
      source: "derived.recommendations.staleness",
      value: staleness,
      confidence: 0.9
    });
  }

  items.push({
    type: "momentum",
    source: "derived.recommendations.momentum",
    value: momentum,
    confidence: 0.9
  });

  return items;
}

function createRecommendation(repo: ObservedRepo, now: Date): Recommendation {
  const summary = createSummary(repo, now);
  const momentum = classifyMomentum(repo, now);
  const proposalKey = createProposalKey(repo, now);
  const proposalTitle = createProposalTitle(repo, now);

  return {
    repoId: repo.id,
    repoName: repo.name,
    score: computeScore(repo, now),
    momentum,
    summary,
    proposalId: createProposalId(repo.id, proposalKey),
    proposalTitle,
    evidence: {
      summary,
      items: createEvidenceItems(repo, now, momentum)
    }
  };
}

export async function readObservedState(
  decisionRepoDir: string,
  config: DecisionRepoConfig
): Promise<ObservedStateSnapshot> {
  const raw = await readFile(join(decisionRepoDir, config.paths.observedCurrent), "utf8");
  return JSON.parse(raw) as ObservedStateSnapshot;
}

export function createDerivedState(observed: ObservedStateSnapshot): DerivedStateSnapshot {
  const now = new Date();
  const recommendations = observed.repos
    .map((repo) => createRecommendation(repo, now))
    .sort((left, right) => right.score - left.score || left.repoName.localeCompare(right.repoName));

  return {
    version: 1,
    generatedAt: now.toISOString(),
    recommendationCount: recommendations.length,
    recommendations
  };
}

export async function persistDerivedState(
  decisionRepoDir: string,
  config: DecisionRepoConfig,
  snapshot: DerivedStateSnapshot
): Promise<string> {
  const timestamp = snapshot.generatedAt.replaceAll(":", "-");
  const currentPath = join(decisionRepoDir, config.paths.derivedCurrent);
  const snapshotPath = join(
    decisionRepoDir,
    config.paths.snapshotsDir,
    "derived",
    `${timestamp}.json`
  );

  const payload = JSON.stringify(snapshot, null, 2) + "\n";

  await writeFile(currentPath, payload, "utf8");
  await writeFile(snapshotPath, payload, "utf8");

  return relative(decisionRepoDir, snapshotPath);
}
