import { describe, expect, test } from "bun:test";
import type {
  ApprovedProposalRecord,
  ApprovedStateSnapshot,
  ObservedStateSnapshot
} from "../src/contracts/types.ts";
import {
  autoAgeProposals,
  classifyProposalBucket,
  computeActiveSuppressions,
  isActiveState,
  isTerminalState
} from "../src/lib/proposal.ts";

function makeApproved(overrides: Partial<ApprovedProposalRecord> = {}): ApprovedProposalRecord {
  return {
    proposalId: "abc123",
    repoId: "repo-a",
    repoName: "alpha",
    title: "Do the thing",
    proposalClass: "fixme",
    state: "accepted",
    decidedAt: new Date().toISOString(),
    rationale: "because",
    ...overrides
  };
}

function makeSnapshot(proposals: ApprovedProposalRecord[]): ApprovedStateSnapshot {
  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    proposalCount: proposals.length,
    proposals
  };
}

function makeObserved(repoIds: string[]): ObservedStateSnapshot {
  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    repoCount: repoIds.length,
    repos: repoIds.map((id) => ({
      id,
      name: id,
      root: id,
      description: null,
      manifestVersion: null,
      lastCommitAt: null,
      commitActivity: { last7d: 0, last30d: 0, last90d: 0 },
      latestTag: null,
      branchCount: 0,
      isDirty: false,
      hasGitHubWorkflows: false,
      workflowCount: 0,
      workflowNames: [],
      workflowSignals: [],
      hasReadme: false,
      hasClaude: false,
      readmeSummary: null,
      readmeHeadings: [],
      readmeStatus: null,
      claudeSummary: null,
      claudeStatus: null,
      claudeTechStack: [],
      dependencies: [],
      primaryLanguage: "unknown",
      projectType: "unknown",
      todoCount: 0,
      fixmeCount: 0
    }))
  };
}

describe("isTerminalState", () => {
  test("returns true for completed, dismissed, outdated, refined", () => {
    expect(isTerminalState("completed")).toBe(true);
    expect(isTerminalState("dismissed")).toBe(true);
    expect(isTerminalState("outdated")).toBe(true);
    expect(isTerminalState("refined")).toBe(true);
  });

  test("returns false for active and pending states", () => {
    expect(isTerminalState("accepted")).toBe(false);
    expect(isTerminalState("postponed")).toBe(false);
    expect(isTerminalState("suggested")).toBe(false);
  });
});

describe("isActiveState", () => {
  test("returns true for accepted and postponed", () => {
    expect(isActiveState("accepted")).toBe(true);
    expect(isActiveState("postponed")).toBe(true);
  });

  test("returns false for all other states", () => {
    expect(isActiveState("completed")).toBe(false);
    expect(isActiveState("dismissed")).toBe(false);
    expect(isActiveState("outdated")).toBe(false);
    expect(isActiveState("refined")).toBe(false);
    expect(isActiveState("suggested")).toBe(false);
  });
});

describe("classifyProposalBucket", () => {
  test("open bucket for accepted and postponed", () => {
    expect(classifyProposalBucket("accepted")).toBe("open");
    expect(classifyProposalBucket("postponed")).toBe("open");
  });

  test("pending bucket for suggested", () => {
    expect(classifyProposalBucket("suggested")).toBe("pending");
  });

  test("closed bucket for terminal states", () => {
    expect(classifyProposalBucket("completed")).toBe("closed");
    expect(classifyProposalBucket("dismissed")).toBe("closed");
    expect(classifyProposalBucket("outdated")).toBe("closed");
    expect(classifyProposalBucket("refined")).toBe("closed");
  });
});

describe("computeActiveSuppressions", () => {
  test("returns accepted proposals as suppressions", () => {
    const snapshot = makeSnapshot([makeApproved({ state: "accepted" })]);
    const result = computeActiveSuppressions(snapshot, new Date());

    expect(result.size).toBe(1);
    expect(result.has("repo-a:fixme")).toBe(true);
  });

  test("returns non-expired postponed proposals as suppressions", () => {
    const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const snapshot = makeSnapshot([makeApproved({ state: "postponed", expiresAt: future })]);
    const result = computeActiveSuppressions(snapshot, new Date());

    expect(result.size).toBe(1);
    expect(result.has("repo-a:fixme")).toBe(true);
  });

  test("does not suppress expired postponed proposals", () => {
    const past = new Date(Date.now() - 1 * 24 * 60 * 60 * 1000).toISOString();
    const snapshot = makeSnapshot([makeApproved({ state: "postponed", expiresAt: past })]);
    const result = computeActiveSuppressions(snapshot, new Date());

    expect(result.size).toBe(0);
  });

  test("postponed proposal without expiresAt suppresses indefinitely", () => {
    const snapshot = makeSnapshot([makeApproved({ state: "postponed", expiresAt: undefined })]);
    const result = computeActiveSuppressions(snapshot, new Date());

    expect(result.size).toBe(1);
    expect(result.has("repo-a:fixme")).toBe(true);
  });

  test("postponed proposal with unparseable expiresAt suppresses indefinitely", () => {
    const snapshot = makeSnapshot([makeApproved({ state: "postponed", expiresAt: "not-a-date" })]);
    const result = computeActiveSuppressions(snapshot, new Date());

    // Invalid date — NaN path — should suppress rather than silently expire
    expect(result.size).toBe(1);
    expect(result.has("repo-a:fixme")).toBe(true);
  });

  test("does not suppress terminal proposals", () => {
    const snapshot = makeSnapshot([
      makeApproved({ state: "completed" }),
      makeApproved({ proposalId: "def456", state: "dismissed" })
    ]);
    const result = computeActiveSuppressions(snapshot, new Date());

    expect(result.size).toBe(0);
  });

  test("suppression key is repoId:proposalClass", () => {
    const snapshot = makeSnapshot([
      makeApproved({ repoId: "x", proposalClass: "deadline", state: "accepted" })
    ]);
    const result = computeActiveSuppressions(snapshot, new Date());

    expect(result.has("x:deadline")).toBe(true);
  });
});

describe("autoAgeProposals", () => {
  test("ages accepted proposals for repos removed from observed state", () => {
    const snapshot = makeSnapshot([makeApproved({ repoId: "removed-repo", state: "accepted" })]);
    const observed = makeObserved(["repo-still-here"]);
    const { snapshot: aged, agedCount } = autoAgeProposals(snapshot, observed, new Date());

    expect(agedCount).toBe(1);
    expect(aged.proposals[0].state).toBe("outdated");
    expect(aged.proposals[0].completedAt).toBeTruthy();
  });

  test("does not age accepted proposals for repos still in observed state", () => {
    const snapshot = makeSnapshot([makeApproved({ repoId: "repo-a", state: "accepted" })]);
    const observed = makeObserved(["repo-a"]);
    const { snapshot: aged, agedCount } = autoAgeProposals(snapshot, observed, new Date());

    expect(agedCount).toBe(0);
    expect(aged.proposals[0].state).toBe("accepted");
  });

  test("ages postponed proposals for repos removed from observed state", () => {
    const snapshot = makeSnapshot([makeApproved({ repoId: "removed-repo", state: "postponed" })]);
    const observed = makeObserved(["repo-still-here"]);
    const { snapshot: aged, agedCount } = autoAgeProposals(snapshot, observed, new Date());

    expect(agedCount).toBe(1);
    expect(aged.proposals[0].state).toBe("outdated");
  });

  test("does not age terminal proposals even if repo is removed", () => {
    const snapshot = makeSnapshot([makeApproved({ repoId: "removed-repo", state: "completed" })]);
    const observed = makeObserved([]);
    const { agedCount } = autoAgeProposals(snapshot, observed, new Date());

    expect(agedCount).toBe(0);
  });

  test("returns original snapshot reference when nothing was aged", () => {
    const snapshot = makeSnapshot([makeApproved({ repoId: "repo-a", state: "accepted" })]);
    const observed = makeObserved(["repo-a"]);
    const { snapshot: result, agedCount } = autoAgeProposals(snapshot, observed, new Date());

    expect(agedCount).toBe(0);
    expect(result).toBe(snapshot);
  });
});
