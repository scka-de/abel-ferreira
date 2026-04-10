import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decideCommand } from "../src/commands/decide.ts";
import { initCommand } from "../src/commands/init.ts";
import type { ObservedStateSnapshot } from "../src/contracts/types.ts";
import { createDerivedState } from "../src/lib/decide.ts";
import { scanCommand } from "../src/commands/scan.ts";
import {
  createDecideFixturePortfolio,
  createGitRepo,
  createGitRepoWithCommitDate,
  writeDecisionRepoConfig,
  writeRepoFile
} from "./support/fixture-portfolio.ts";
const cleanupDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    cleanupDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))
  );
});

describe("decide command", () => {
  test("derives ranked recommendations from observed state", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "machiavelli-decide-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await createGitRepo(sourcesDir, "alpha", "# Alpha\n\nTODO: ship\nFIXME: polish\n");
    await createGitRepo(sourcesDir, "beta", "# Beta\n");

    await writeDecisionRepoConfig(decisionRepoDir);

    await scanCommand.run({ cwd: decisionRepoDir, args: [] });

    const result = await decideCommand.run({
      cwd: baseDir,
      args: ["decision-repo"]
    });

    expect(result.ok).toBe(true);
    expect(result.summary).toContain("Top focus: alpha");
    expect(result.summary).toContain("Why now:");
    expect(result.summary).toContain("Why not next:");
    expect(result.summary).toContain("beta");
    expect(result.nextStep).toContain("Proposal:");

    const derivedCurrent = JSON.parse(
      await readFile(join(decisionRepoDir, "state/derived/current.json"), "utf8")
    );

    expect(derivedCurrent.recommendationCount).toBe(2);
    expect(derivedCurrent.recommendations[0].repoName).toBe("alpha");
    expect(derivedCurrent.recommendations[0].evidence.items.length).toBeGreaterThan(0);
    expect(derivedCurrent.recommendations[0].whyNow.length).toBeGreaterThan(0);
    expect(derivedCurrent.recommendations[0].proposalClass).toBeTruthy();
    expect(derivedCurrent.recommendations[0].comparisonWins).toBeGreaterThanOrEqual(0);
    expect(Array.isArray(derivedCurrent.recommendations[0].beatsOn)).toBe(true);
    expect(derivedCurrent.topFocusContext.repoName).toBe("alpha");
  });

  test("prioritizes dirty repos and emits a checkpoint-focused proposal", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "machiavelli-decide-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });

    const alpha = await createGitRepo(sourcesDir, "alpha", "# Alpha\n");
    await createGitRepo(sourcesDir, "beta", "# Beta\n");
    await writeRepoFile(alpha, "package.json", '{ "name": "alpha" }\n');

    await writeDecisionRepoConfig(decisionRepoDir);
    await scanCommand.run({ cwd: decisionRepoDir, args: [] });
    await decideCommand.run({ cwd: decisionRepoDir, args: [] });

    const derivedCurrent = JSON.parse(
      await readFile(join(decisionRepoDir, "state/derived/current.json"), "utf8")
    );
    const topRecommendation = derivedCurrent.recommendations[0];

    expect(topRecommendation.repoName).toBe("alpha");
    expect(topRecommendation.proposalTitle).toContain("clean checkpoint");
    expect(
      topRecommendation.evidence.items.some(
        (item: { type: string; value: string }) =>
          item.type === "working_tree" && item.value === "dirty"
      )
    ).toBe(true);
  });

  test("keeps recommendation ordering stable when scores tie", async () => {
    const observed: ObservedStateSnapshot = {
      version: 1,
      generatedAt: new Date().toISOString(),
      repoCount: 2,
      repos: [
        {
          id: "b",
          name: "beta",
          root: "beta",
          description: null,
          manifestVersion: null,
          lastCommitAt: null,
          commitActivity: {
            last7d: 0,
            last30d: 0,
            last90d: 0
          },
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
        },
        {
          id: "a",
          name: "alpha",
          root: "alpha",
          description: null,
          manifestVersion: null,
          lastCommitAt: null,
          commitActivity: {
            last7d: 0,
            last30d: 0,
            last90d: 0
          },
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
        }
      ]
    };

    const derived = createDerivedState(observed, {
      version: 1,
      scan: { roots: [] },
      decision: { repos: {} },
      paths: {
        observedCurrent: "state/observed/current.json",
        derivedCurrent: "state/derived/current.json",
        approvedCurrent: "state/approved/current.json",
        snapshotsDir: "snapshots",
        siteDir: "site"
      }
    });

    expect(derived.recommendations.map((entry) => entry.repoName)).toEqual(["alpha", "beta"]);
  });

  test("uses a restart proposal for stale repos", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "machiavelli-decide-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await createGitRepoWithCommitDate(
      sourcesDir,
      "archive",
      "# Archive\n",
      "2025-01-01T12:00:00.000Z"
    );

    await writeDecisionRepoConfig(decisionRepoDir);
    await scanCommand.run({ cwd: decisionRepoDir, args: [] });
    await decideCommand.run({ cwd: decisionRepoDir, args: [] });

    const derivedCurrent = JSON.parse(
      await readFile(join(decisionRepoDir, "state/derived/current.json"), "utf8")
    );
    const recommendation = derivedCurrent.recommendations[0];

    expect(recommendation.proposalTitle).toContain("Re-open the repo");
    expect(
      recommendation.evidence.items.some(
        (item: { type: string; value: string }) =>
          item.type === "staleness" && item.value === "stale"
      )
    ).toBe(true);
  });

  test("prioritizes high-value repos over noisier repos when manual context says they matter", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "machiavelli-decide-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await createGitRepo(sourcesDir, "alpha", "# Alpha\n\nTODO: tidy docs\n");
    await createGitRepo(sourcesDir, "beta", "# Beta\n");

    await writeDecisionRepoConfig(decisionRepoDir, ["../sources"], {
      beta: {
        manualPriority: 5,
        strategicValue: 5,
        projectRole: "bet"
      }
    });
    await scanCommand.run({ cwd: decisionRepoDir, args: [] });
    await decideCommand.run({ cwd: decisionRepoDir, args: [] });

    const derivedCurrent = JSON.parse(
      await readFile(join(decisionRepoDir, "state/derived/current.json"), "utf8")
    );
    const recommendation = derivedCurrent.recommendations[0];

    expect(recommendation.repoName).toBe("beta");
    expect(
      recommendation.evidence.items.some(
        (item: { type: string; value: string }) =>
          item.type === "manual_priority" && item.value === "5"
      )
    ).toBe(true);
  });

  test("uses a deadline-aware proposal when a near-term deadline exists", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "machiavelli-decide-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await createGitRepo(sourcesDir, "alpha", "# Alpha\n");
    await createGitRepo(sourcesDir, "beta", "# Beta\n\nTODO: ship\n");

    await writeDecisionRepoConfig(decisionRepoDir, ["../sources"], {
      alpha: {
        deadline: tomorrow,
        strategicValue: 4
      }
    });
    await scanCommand.run({ cwd: decisionRepoDir, args: [] });
    await decideCommand.run({ cwd: decisionRepoDir, args: [] });

    const derivedCurrent = JSON.parse(
      await readFile(join(decisionRepoDir, "state/derived/current.json"), "utf8")
    );
    const recommendation = derivedCurrent.recommendations[0];

    expect(recommendation.repoName).toBe("alpha");
    expect(recommendation.proposalTitle).toContain("deadline");
    expect(
      recommendation.evidence.items.some(
        (item: { type: string; value: string }) =>
          item.type === "deadline" && item.value === tomorrow
      )
    ).toBe(true);
  });

  test("deprioritizes blocked repos when another repo is ready to move", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "machiavelli-decide-"));
    cleanupDirs.push(baseDir);

    const { decisionRepoDir } = await createDecideFixturePortfolio(baseDir, "blocked-vs-ready");

    await writeDecisionRepoConfig(decisionRepoDir, ["../sources"], {
      alpha: {
        manualPriority: 5,
        strategicValue: 5,
        blocked: true
      },
      beta: {
        manualPriority: 3,
        strategicValue: 3
      }
    });
    await scanCommand.run({ cwd: decisionRepoDir, args: [] });
    await decideCommand.run({ cwd: decisionRepoDir, args: [] });

    const derivedCurrent = JSON.parse(
      await readFile(join(decisionRepoDir, "state/derived/current.json"), "utf8")
    );
    const recommendation = derivedCurrent.recommendations[0];

    expect(recommendation.repoName).toBe("beta");
    expect(recommendation.comparisonWins).toBeGreaterThanOrEqual(0);
    expect(derivedCurrent.recommendations[1].repoName).toBe("alpha");
    expect(derivedCurrent.recommendations[0].decisionState).toBe("focus-now");
    expect(derivedCurrent.recommendations[1].decisionState).toBe("focus-later");
    expect(
      derivedCurrent.recommendations[1].evidence.items.some(
        (item: { type: string; value: string }) =>
          item.type === "blocked" && item.value === "true"
      )
    ).toBe(true);
  });

  test("keeps blocked repos in focus-now when a local next task is explicitly known", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "machiavelli-decide-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await createGitRepo(sourcesDir, "alpha", "# Alpha\n");
    await createGitRepo(sourcesDir, "beta", "# Beta\n");

    await writeDecisionRepoConfig(decisionRepoDir, ["../sources"], {
      alpha: {
        blocked: true,
        nextTaskKnown: true,
        strategicValue: 5,
        manualPriority: 5
      },
      beta: {
        strategicValue: 1,
        manualPriority: 1
      }
    });

    await scanCommand.run({ cwd: decisionRepoDir, args: [] });
    await decideCommand.run({ cwd: decisionRepoDir, args: [] });

    const derivedCurrent = JSON.parse(
      await readFile(join(decisionRepoDir, "state/derived/current.json"), "utf8")
    );
    const alphaRecommendation = derivedCurrent.recommendations.find(
      (entry: { repoName: string }) => entry.repoName === "alpha"
    );

    expect(alphaRecommendation.decisionState).toBe("focus-now");
    expect(alphaRecommendation.proposalClass).toBe("blocked-actionable");
    expect(Array.isArray(alphaRecommendation.beatsOn)).toBe(true);
    expect(alphaRecommendation.proposalTitle).toContain("local step");
    expect(alphaRecommendation.whyNotNow).toContain("the repo is blocked by an external dependency");
    expect(
      alphaRecommendation.evidence.items.some(
        (item: { type: string; value: string }) =>
          item.type === "next_task_known" && item.value === "true"
      )
    ).toBe(true);
  });

  test("keeps proposal id stable when wording changes within the same proposal class", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "machiavelli-decide-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    const repoDir = await createGitRepoWithCommitDate(
      sourcesDir,
      "alpha",
      "# Alpha\n",
      "2025-01-01T12:00:00.000Z"
    );

    await writeDecisionRepoConfig(decisionRepoDir);

    await scanCommand.run({ cwd: decisionRepoDir, args: [] });
    await decideCommand.run({ cwd: decisionRepoDir, args: [] });

    const firstDerived = JSON.parse(
      await readFile(join(decisionRepoDir, "state/derived/current.json"), "utf8")
    );

    await writeRepoFile(repoDir, "package.json", '{ "name": "alpha" }\n');
    await scanCommand.run({ cwd: decisionRepoDir, args: [] });
    await decideCommand.run({ cwd: decisionRepoDir, args: [] });

    const secondDerived = JSON.parse(
      await readFile(join(decisionRepoDir, "state/derived/current.json"), "utf8")
    );

    expect(firstDerived.recommendations[0].proposalTitle).not.toBe(
      secondDerived.recommendations[0].proposalTitle
    );
    expect(firstDerived.recommendations[0].proposalClass).toBe(
      secondDerived.recommendations[0].proposalClass
    );
    expect(firstDerived.recommendations[0].proposalId).toBe(
      secondDerived.recommendations[0].proposalId
    );
  });

  test("classifies archive-role repos as ignore-for-now", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "machiavelli-decide-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await createGitRepo(sourcesDir, "alpha", "# Alpha\n\nTODO: ship\n");
    await createGitRepo(sourcesDir, "beta", "# Beta\n");

    await writeDecisionRepoConfig(decisionRepoDir, ["../sources"], {
      beta: {
        manualPriority: 5,
        strategicValue: 5,
        projectRole: "archive"
      }
    });

    await scanCommand.run({ cwd: decisionRepoDir, args: [] });
    await decideCommand.run({ cwd: decisionRepoDir, args: [] });

    const derivedCurrent = JSON.parse(
      await readFile(join(decisionRepoDir, "state/derived/current.json"), "utf8")
    );
    const archivedRecommendation = derivedCurrent.recommendations.find(
      (entry: { repoName: string }) => entry.repoName === "beta"
    );

    expect(derivedCurrent.recommendations[0].repoName).toBe("alpha");
    expect(archivedRecommendation.decisionState).toBe("ignore-for-now");
    expect(archivedRecommendation.score).toBe(0);
    expect(archivedRecommendation.proposalClass).toBe("ignore-for-now");
    expect(
      archivedRecommendation.evidence.items.some(
        (item: { type: string; value: string }) =>
          item.type === "decision_state" && item.value === "ignore-for-now"
      )
    ).toBe(true);
  });

  test("uses upside and risk inputs to elevate a quiet but strategically urgent repo", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "machiavelli-decide-"));
    cleanupDirs.push(baseDir);

    const { decisionRepoDir } = await createDecideFixturePortfolio(baseDir, "quiet-high-upside");

    await writeDecisionRepoConfig(decisionRepoDir, ["../sources"], {
      beta: {
        strategicValue: 4,
        expectedUpside: 5,
        riskIfIgnored: 5,
        nextTaskKnown: true
      }
    });

    await scanCommand.run({ cwd: decisionRepoDir, args: [] });
    await decideCommand.run({ cwd: decisionRepoDir, args: [] });

    const derivedCurrent = JSON.parse(
      await readFile(join(decisionRepoDir, "state/derived/current.json"), "utf8")
    );
    const topRecommendation = derivedCurrent.recommendations[0];

    expect(topRecommendation.repoName).toBe("beta");
    expect(topRecommendation.decisionState).toBe("focus-now");
    expect(topRecommendation.whyNow).toContain("expected upside for the next hour is high");
    expect(
      topRecommendation.evidence.items.some(
        (item: { type: string; value: string }) =>
          item.type === "expected_upside" && item.value === "5"
      )
    ).toBe(true);
    expect(
      topRecommendation.evidence.items.some(
        (item: { type: string; value: string }) =>
          item.type === "risk_if_ignored" && item.value === "5"
      )
    ).toBe(true);
  });

  test("treats doNotFocusBefore as a hard hold, not just a soft penalty", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "machiavelli-decide-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");
    const holdUntil = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await createGitRepo(sourcesDir, "alpha", "# Alpha\n\nTODO: ship\n");
    await createGitRepo(sourcesDir, "beta", "# Beta\n");

    await writeDecisionRepoConfig(decisionRepoDir, ["../sources"], {
      alpha: {
        manualPriority: 5,
        strategicValue: 5,
        doNotFocusBefore: holdUntil
      },
      beta: {
        manualPriority: 1,
        strategicValue: 1
      }
    });

    await scanCommand.run({ cwd: decisionRepoDir, args: [] });
    await decideCommand.run({ cwd: decisionRepoDir, args: [] });

    const derivedCurrent = JSON.parse(
      await readFile(join(decisionRepoDir, "state/derived/current.json"), "utf8")
    );
    const heldRecommendation = derivedCurrent.recommendations.find(
      (entry: { repoName: string }) => entry.repoName === "alpha"
    );

    expect(derivedCurrent.recommendations[0].repoName).toBe("beta");
    expect(derivedCurrent.recommendations[0].decisionState).toBe("focus-now");
    expect(heldRecommendation.decisionState).toBe("focus-later");
    expect(heldRecommendation.score).toBe(0);
    expect(heldRecommendation.proposalClass).toBe("focus-hold");
    expect(heldRecommendation.proposalTitle).toContain("Do not focus");
  });

  test("uses repo root keys to avoid leaking context across duplicate repo names", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "machiavelli-decide-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourceA = join(baseDir, "source-a");
    const sourceB = join(baseDir, "source-b");

    await mkdir(sourceA, { recursive: true });
    await mkdir(sourceB, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await createGitRepo(sourceA, "shared", "# Shared A\n");
    await createGitRepo(sourceB, "shared", "# Shared B\n");

    await writeDecisionRepoConfig(decisionRepoDir, ["../source-a", "../source-b"]);
    await scanCommand.run({ cwd: decisionRepoDir, args: [] });

    const observedCurrent = JSON.parse(
      await readFile(join(decisionRepoDir, "state/observed/current.json"), "utf8")
    );
    const sourceBRepo = observedCurrent.repos.find(
      (repo: { id: string; root: string }) => repo.id && repo.root === "shared"
    );

    if (!sourceBRepo) {
      throw new Error("Expected one duplicate-name repo to be present after scan.");
    }

    await writeDecisionRepoConfig(decisionRepoDir, ["../source-a", "../source-b"], {
      shared: {
        manualPriority: 4,
        strategicValue: 4
      },
      [`id:${sourceBRepo.id}`]: {
        manualPriority: 1,
        strategicValue: 1
      }
    });

    await scanCommand.run({ cwd: decisionRepoDir, args: [] });
    await decideCommand.run({ cwd: decisionRepoDir, args: [] });

    const derivedCurrent = JSON.parse(
      await readFile(join(decisionRepoDir, "state/derived/current.json"), "utf8")
    );
    const sharedRecommendations = derivedCurrent.recommendations.filter(
      (entry: { repoName: string }) => entry.repoName === "shared"
    );

    expect(sharedRecommendations).toHaveLength(2);
    expect(
      sharedRecommendations.some(
        (entry: { evidence: { items: Array<{ type: string; value: string }> } }) =>
          entry.evidence.items.some(
            (item) => item.type === "manual_priority" && item.value === "1"
          )
      )
    ).toBe(true);
    expect(
      sharedRecommendations.some(
        (entry: { evidence: { items: Array<{ type: string }> } }) =>
          !entry.evidence.items.some((item) => item.type === "manual_priority")
      )
    ).toBe(true);
  });

  test("handles a portfolio with mixed repo maturity levels", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "machiavelli-decide-"));
    cleanupDirs.push(baseDir);

    const { decisionRepoDir } = await createDecideFixturePortfolio(baseDir, "maturity-spectrum");

    await writeDecisionRepoConfig(decisionRepoDir, ["../sources"], {
      "new-bet": {
        strategicValue: 5,
        expectedUpside: 5,
        nextTaskKnown: true,
        projectRole: "bet"
      },
      "maintenance-core": {
        strategicValue: 3,
        riskIfIgnored: 4,
        projectRole: "maintenance"
      },
      "legacy-archive": {
        strategicValue: 1,
        projectRole: "archive"
      }
    });

    await scanCommand.run({ cwd: decisionRepoDir, args: [] });
    await decideCommand.run({ cwd: decisionRepoDir, args: [] });

    const derivedCurrent = JSON.parse(
      await readFile(join(decisionRepoDir, "state/derived/current.json"), "utf8")
    );
    const topRecommendation = derivedCurrent.recommendations[0];
    const archivedRecommendation = derivedCurrent.recommendations.find(
      (entry: { repoName: string }) => entry.repoName === "legacy-archive"
    );

    expect(topRecommendation.repoName).toBe("new-bet");
    expect(topRecommendation.decisionState).toBe("focus-now");
    expect(topRecommendation.comparisonWins).toBeGreaterThanOrEqual(0);
    expect(archivedRecommendation.decisionState).toBe("ignore-for-now");
  });

  test("handles products at different lifecycle stages in the same portfolio", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "machiavelli-decide-"));
    cleanupDirs.push(baseDir);

    const { decisionRepoDir } = await createDecideFixturePortfolio(baseDir, "lifecycle-spectrum");
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const holdUntil = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();

    await writeDecisionRepoConfig(decisionRepoDir, ["../sources"], {
      "discovery-lab": {
        projectRole: "bet",
        expectedUpside: 4
      },
      "launch-window": {
        deadline: tomorrow,
        strategicValue: 4,
        riskIfIgnored: 5,
        nextTaskKnown: true
      },
      "maintenance-service": {
        projectRole: "maintenance",
        riskIfIgnored: 4
      },
      "parked-bet": {
        projectRole: "bet",
        doNotFocusBefore: holdUntil,
        strategicValue: 5
      }
    });

    await scanCommand.run({ cwd: decisionRepoDir, args: [] });
    await decideCommand.run({ cwd: decisionRepoDir, args: [] });

    const derivedCurrent = JSON.parse(
      await readFile(join(decisionRepoDir, "state/derived/current.json"), "utf8")
    );
    const topRecommendation = derivedCurrent.recommendations[0];
    const parkedRecommendation = derivedCurrent.recommendations.find(
      (entry: { repoName: string }) => entry.repoName === "parked-bet"
    );

    expect(topRecommendation.repoName).toBe("launch-window");
    expect(topRecommendation.proposalClass).toBe("deadline");
    expect(topRecommendation.comparisonWins).toBeGreaterThan(0);
    expect(topRecommendation.beats.length).toBeGreaterThan(0);
    expect(topRecommendation.beatsOn).toContain("deadline");
    expect(derivedCurrent.topFocusContext.whyNotNext.length).toBeGreaterThan(0);
    expect(parkedRecommendation.decisionState).toBe("focus-later");
  });

  test("distinguishes strong, weak, and misleading signal quality", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "machiavelli-decide-"));
    cleanupDirs.push(baseDir);

    const { decisionRepoDir } = await createDecideFixturePortfolio(baseDir, "signal-quality-spectrum");

    await writeDecisionRepoConfig(decisionRepoDir, ["../sources"], {
      "weak-signals": {
        strategicValue: 5,
        expectedUpside: 5,
        nextTaskKnown: true
      },
      "misleading-signals": {
        strategicValue: 1
      }
    });

    await scanCommand.run({ cwd: decisionRepoDir, args: [] });
    await decideCommand.run({ cwd: decisionRepoDir, args: [] });

    const derivedCurrent = JSON.parse(
      await readFile(join(decisionRepoDir, "state/derived/current.json"), "utf8")
    );
    const weakSignalsRecommendation = derivedCurrent.recommendations.find(
      (entry: { repoName: string }) => entry.repoName === "weak-signals"
    );
    const misleadingRecommendation = derivedCurrent.recommendations.find(
      (entry: { repoName: string }) => entry.repoName === "misleading-signals"
    );
    expect(weakSignalsRecommendation.repoName).toBe("weak-signals");
    expect(weakSignalsRecommendation.decisionState).toBe("focus-now");
    expect(weakSignalsRecommendation.whyNow).toContain("expected upside for the next hour is high");
    expect(weakSignalsRecommendation.comparisonWins).toBeGreaterThanOrEqual(0);
    expect(
      weakSignalsRecommendation.whyNow.some((reason: string) => reason.includes("beats"))
    ).toBe(true);
    expect(weakSignalsRecommendation.beatsOn.length).toBeGreaterThan(0);
    expect(misleadingRecommendation.whyNow.some((reason: string) => reason.includes("TODO"))).toBe(
      false
    );
  });

  test("uses workflow and activity signals to preserve momentum when execution path is clear", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "machiavelli-decide-"));
    cleanupDirs.push(baseDir);

    const { decisionRepoDir } = await createDecideFixturePortfolio(baseDir, "momentum-vs-noise");

    await writeDecisionRepoConfig(decisionRepoDir, ["../sources"]);
    await scanCommand.run({ cwd: decisionRepoDir, args: [] });
    await decideCommand.run({ cwd: decisionRepoDir, args: [] });

    const derived = JSON.parse(
      await readFile(join(decisionRepoDir, "state/derived/current.json"), "utf8")
    );

    expect(derived.recommendations[0].repoName).toBe("alpha");
    expect(derived.recommendations[0].proposalClass).toBe("momentum-path");
    expect(
      derived.recommendations[0].whyNow.some((reason: string) =>
        reason.includes("automation signals make the execution path clearer")
      )
    ).toBe(true);
    expect(
      derived.recommendations[0].beats.some((reason: string) =>
        reason.includes("clearer operational path") ||
        reason.includes("better documented current intent") ||
        reason.includes("more anchored release context")
      )
    ).toBe(true);
  });

  test("penalizes repos that are quiet and underspecified when compared to clearer options", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "machiavelli-decide-"));
    cleanupDirs.push(baseDir);

    const { decisionRepoDir } = await createDecideFixturePortfolio(baseDir, "underspecified-vs-clear");

    await writeDecisionRepoConfig(decisionRepoDir, ["../sources"]);
    await scanCommand.run({ cwd: decisionRepoDir, args: [] });
    await decideCommand.run({ cwd: decisionRepoDir, args: [] });

    const derived = JSON.parse(
      await readFile(join(decisionRepoDir, "state/derived/current.json"), "utf8")
    );

    const alpha = derived.recommendations.find(
      (repo: { repoName: string }) => repo.repoName === "alpha"
    );
    const beta = derived.recommendations.find(
      (repo: { repoName: string }) => repo.repoName === "beta"
    );

    expect(alpha).toBeTruthy();
    expect(beta).toBeTruthy();
    expect(beta?.repoName).toBe("beta");
    expect(alpha?.decisionState).toBe("focus-later");
    expect(alpha?.whyNotNow.some((reason: string) => reason.includes("underspecified"))).toBe(true);
    expect((beta?.readiness ?? 0)).toBeGreaterThan(alpha?.readiness ?? 0);
  });
});
