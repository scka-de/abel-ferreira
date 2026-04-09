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

function createProposalId(repoId: string, title: string): string {
  return createHash("sha1").update(`${repoId}:${title}`).digest("hex").slice(0, 12);
}

function daysSince(isoDate: string | null, now: Date): number | null {
  if (!isoDate) {
    return null;
  }

  const timestamp = new Date(isoDate).getTime();
  return Math.floor((now.getTime() - timestamp) / (1000 * 60 * 60 * 24));
}

function computeScore(repo: ObservedRepo, now: Date): number {
  const recencyDays = daysSince(repo.lastCommitAt, now);
  const recencyBoost =
    recencyDays === null ? 0 : recencyDays <= 3 ? 30 : recencyDays <= 14 ? 15 : 5;

  return (
    recencyBoost +
    repo.todoCount * 10 +
    repo.fixmeCount * 12 +
    repo.branchCount * 3 +
    (repo.hasClaude ? 4 : 0) +
    (repo.hasReadme ? 2 : 0)
  );
}

function classifyMomentum(repo: ObservedRepo, now: Date): "active" | "warming" | "cold" {
  const recencyDays = daysSince(repo.lastCommitAt, now);

  if (recencyDays !== null && recencyDays <= 7) {
    return "active";
  }

  if (repo.todoCount > 0 || repo.fixmeCount > 0 || repo.branchCount > 1) {
    return "warming";
  }

  return "cold";
}

function createSummary(repo: ObservedRepo, now: Date): string {
  const parts: string[] = [];
  const recencyDays = daysSince(repo.lastCommitAt, now);

  if (recencyDays === null) {
    parts.push("no commits detected");
  } else if (recencyDays === 0) {
    parts.push("touched today");
  } else {
    parts.push(`last commit ${recencyDays} day${recencyDays === 1 ? "" : "s"} ago`);
  }

  if (repo.fixmeCount > 0) {
    parts.push(`${repo.fixmeCount} FIXME marker${repo.fixmeCount === 1 ? "" : "s"}`);
  }

  if (repo.todoCount > 0) {
    parts.push(`${repo.todoCount} TODO marker${repo.todoCount === 1 ? "" : "s"}`);
  }

  parts.push(`${repo.branchCount} branch${repo.branchCount === 1 ? "" : "es"}`);

  return parts.join(" + ");
}

function createRecommendation(repo: ObservedRepo, now: Date): Recommendation {
  const summary = createSummary(repo, now);
  const proposalTitle =
    repo.fixmeCount > 0
      ? "Resolve the highest-signal FIXME before it spreads"
      : repo.todoCount > 0
        ? "Pick the most actionable TODO and turn it into a tracked task"
        : repo.branchCount > 1
          ? "Review branch drift and collapse competing lines of work"
          : "Review the repo state and choose the next concrete task";
  const momentum = classifyMomentum(repo, now);

  return {
    repoId: repo.id,
    repoName: repo.name,
    score: computeScore(repo, now),
    momentum,
    summary,
    proposalId: createProposalId(repo.id, proposalTitle),
    proposalTitle,
    evidence: {
      summary,
      items: [
        {
          type: "last_commit",
          source: "observed.repos.lastCommitAt",
          value: repo.lastCommitAt ?? "none",
          confidence: 1
        },
        {
          type: "todo_count",
          source: "observed.repos.todoCount",
          value: String(repo.todoCount),
          confidence: 1
        },
        {
          type: "fixme_count",
          source: "observed.repos.fixmeCount",
          value: String(repo.fixmeCount),
          confidence: 1
        },
        {
          type: "branch_count",
          source: "observed.repos.branchCount",
          value: String(repo.branchCount),
          confidence: 1
        },
        {
          type: "momentum",
          source: "derived.recommendations.momentum",
          value: momentum,
          confidence: 0.9
        }
      ]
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
