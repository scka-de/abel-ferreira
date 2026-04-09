import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { decideCommand } from "../src/commands/decide.ts";
import { initCommand } from "../src/commands/init.ts";
import type { ObservedStateSnapshot } from "../src/contracts/types.ts";
import { createDerivedState } from "../src/lib/decide.ts";
import { scanCommand } from "../src/commands/scan.ts";

const execFileAsync = promisify(execFile);
const cleanupDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    cleanupDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))
  );
});

async function createGitRepo(root: string, name: string, readmeContent: string): Promise<string> {
  const repoDir = join(root, name);

  await mkdir(repoDir, { recursive: true });
  await execFileAsync("git", ["init", repoDir]);
  await execFileAsync("git", ["-C", repoDir, "config", "user.name", "Machiavelli Test"]);
  await execFileAsync("git", ["-C", repoDir, "config", "user.email", "test@example.com"]);
  await writeFile(join(repoDir, "README.md"), readmeContent, "utf8");
  await execFileAsync("git", ["-C", repoDir, "add", "README.md"]);
  await execFileAsync("git", ["-C", repoDir, "commit", "-m", "Initial commit"]);

  return repoDir;
}

async function createGitRepoWithCommitDate(
  root: string,
  name: string,
  readmeContent: string,
  commitDate: string
): Promise<string> {
  const repoDir = join(root, name);

  await mkdir(repoDir, { recursive: true });
  await execFileAsync("git", ["init", repoDir]);
  await execFileAsync("git", ["-C", repoDir, "config", "user.name", "Machiavelli Test"]);
  await execFileAsync("git", ["-C", repoDir, "config", "user.email", "test@example.com"]);
  await writeFile(join(repoDir, "README.md"), readmeContent, "utf8");
  await execFileAsync("git", ["-C", repoDir, "add", "README.md"]);
  await execFileAsync("git", ["-C", repoDir, "commit", "-m", "Initial commit"], {
    env: {
      ...process.env,
      GIT_AUTHOR_DATE: commitDate,
      GIT_COMMITTER_DATE: commitDate
    }
  });

  return repoDir;
}

async function writeRepoFile(repoDir: string, relativePath: string, content: string): Promise<void> {
  await writeFile(join(repoDir, relativePath), content, "utf8");
}

async function writeDecisionRepoConfig(decisionRepoDir: string): Promise<void> {
  await writeFile(
    join(decisionRepoDir, "machiavelli.config.json"),
    JSON.stringify(
      {
        version: 1,
        scan: {
          roots: ["../sources"]
        },
        paths: {
          observedCurrent: "state/observed/current.json",
          derivedCurrent: "state/derived/current.json",
          approvedCurrent: "state/approved/current.json",
          snapshotsDir: "snapshots",
          siteDir: "site"
        }
      },
      null,
      2
    ) + "\n",
    "utf8"
  );
}

async function createBranch(repoDir: string, branchName: string): Promise<void> {
  await execFileAsync("git", ["-C", repoDir, "branch", branchName]);
}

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

    const derivedCurrent = JSON.parse(
      await readFile(join(decisionRepoDir, "state/derived/current.json"), "utf8")
    );

    expect(derivedCurrent.recommendationCount).toBe(2);
    expect(derivedCurrent.recommendations[0].repoName).toBe("alpha");
    expect(derivedCurrent.recommendations[0].evidence.items.length).toBeGreaterThan(0);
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
          lastCommitAt: null,
          branchCount: 0,
          isDirty: false,
          hasReadme: false,
          hasClaude: false,
          projectType: "unknown",
          todoCount: 0,
          fixmeCount: 0
        },
        {
          id: "a",
          name: "alpha",
          root: "alpha",
          lastCommitAt: null,
          branchCount: 0,
          isDirty: false,
          hasReadme: false,
          hasClaude: false,
          projectType: "unknown",
          todoCount: 0,
          fixmeCount: 0
        }
      ]
    };

    const derived = createDerivedState(observed);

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

  test("combines stale state with TODO signals in proposal wording", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "machiavelli-decide-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await createGitRepoWithCommitDate(
      sourcesDir,
      "archive",
      "# Archive\n\nTODO: restart the release loop\n",
      "2025-01-01T12:00:00.000Z"
    );

    await writeDecisionRepoConfig(decisionRepoDir);
    await scanCommand.run({ cwd: decisionRepoDir, args: [] });
    await decideCommand.run({ cwd: decisionRepoDir, args: [] });

    const derivedCurrent = JSON.parse(
      await readFile(join(decisionRepoDir, "state/derived/current.json"), "utf8")
    );
    const recommendation = derivedCurrent.recommendations[0];

    expect(recommendation.proposalTitle).toContain("choosing one TODO");
  });

  test("uses a branch-drift proposal when multiple branches accumulate", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "machiavelli-decide-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });

    const repoDir = await createGitRepo(sourcesDir, "alpha", "# Alpha\n");
    await createBranch(repoDir, "experiment-a");
    await createBranch(repoDir, "experiment-b");
    await createBranch(repoDir, "experiment-c");

    await writeDecisionRepoConfig(decisionRepoDir);
    await scanCommand.run({ cwd: decisionRepoDir, args: [] });
    await decideCommand.run({ cwd: decisionRepoDir, args: [] });

    const derivedCurrent = JSON.parse(
      await readFile(join(decisionRepoDir, "state/derived/current.json"), "utf8")
    );
    const recommendation = derivedCurrent.recommendations[0];

    expect(recommendation.proposalTitle).toContain("Collapse branch drift");
    expect(recommendation.summary).toContain("high branch drift");
    expect(
      recommendation.evidence.items.some(
        (item: { type: string; value: string }) =>
          item.type === "branch_drift" && item.value === "high"
      )
    ).toBe(true);
  });

  test("combines dirty state with branch drift in proposal wording", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "machiavelli-decide-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });

    const repoDir = await createGitRepo(sourcesDir, "alpha", "# Alpha\n");
    await createBranch(repoDir, "experiment-a");
    await createBranch(repoDir, "experiment-b");
    await createBranch(repoDir, "experiment-c");
    await writeRepoFile(repoDir, "package.json", '{ "name": "alpha" }\n');

    await writeDecisionRepoConfig(decisionRepoDir);
    await scanCommand.run({ cwd: decisionRepoDir, args: [] });
    await decideCommand.run({ cwd: decisionRepoDir, args: [] });

    const derivedCurrent = JSON.parse(
      await readFile(join(decisionRepoDir, "state/derived/current.json"), "utf8")
    );
    const recommendation = derivedCurrent.recommendations[0];

    expect(recommendation.proposalTitle).toContain("Stabilize the in-flight work");
    expect(recommendation.proposalTitle).toContain("competing directions");
  });

  test("keeps proposal id stable when wording changes within the same proposal class", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "machiavelli-decide-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    const repoDir = await createGitRepo(sourcesDir, "alpha", "# Alpha\n");

    await writeDecisionRepoConfig(decisionRepoDir);
    await writeRepoFile(repoDir, "scratch.txt", "in-flight work\n");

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
    expect(firstDerived.recommendations[0].proposalId).toBe(
      secondDerived.recommendations[0].proposalId
    );
  });
});
