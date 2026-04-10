import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import type { DecisionRepoConfig } from "../../src/contracts/types.ts";
import { initCommand } from "../../src/commands/init.ts";

const execFileAsync = promisify(execFile);

export type DecideFixtureName =
  | "blocked-vs-ready"
  | "quiet-high-upside"
  | "maturity-spectrum"
  | "lifecycle-spectrum"
  | "signal-quality-spectrum";

export async function createGitRepo(
  root: string,
  name: string,
  readmeContent: string
): Promise<string> {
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

export async function createGitRepoWithCommitDate(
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

export async function createBranch(repoDir: string, branchName: string): Promise<void> {
  await execFileAsync("git", ["-C", repoDir, "branch", branchName]);
}

export async function writeRepoFile(
  repoDir: string,
  relativePath: string,
  content: string
): Promise<void> {
  await writeFile(join(repoDir, relativePath), content, "utf8");
}

export async function writeDecisionRepoConfig(
  decisionRepoDir: string,
  roots: string[] = ["../sources"],
  decisionOverrides?: DecisionRepoConfig["decision"]["repos"]
): Promise<void> {
  await writeFile(
    join(decisionRepoDir, "machiavelli.config.json"),
    JSON.stringify(
      {
        version: 1,
        scan: {
          roots
        },
        decision: {
          repos: decisionOverrides ?? {}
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

export async function createDecideFixturePortfolio(
  baseDir: string,
  fixtureName: DecideFixtureName
): Promise<{ decisionRepoDir: string; sourcesDir: string }> {
  const decisionRepoDir = join(baseDir, "decision-repo");
  const sourcesDir = join(baseDir, "sources");

  await mkdir(sourcesDir, { recursive: true });
  await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });

  if (fixtureName === "blocked-vs-ready") {
    await createGitRepo(sourcesDir, "alpha", "# Alpha\n");
    const betaRepo = await createGitRepo(sourcesDir, "beta", "# Beta\n");
    await writeRepoFile(betaRepo, "TODO.md", "TODO: ship the release loop\n");
  }

  if (fixtureName === "quiet-high-upside") {
    await createGitRepo(sourcesDir, "alpha", "# Alpha\n\nTODO: tidy docs\nFIXME: polish\n");
    await createGitRepo(sourcesDir, "beta", "# Beta\n");
  }

  if (fixtureName === "maturity-spectrum") {
    await createGitRepo(sourcesDir, "new-bet", "# New Bet\n");
    const activeBuild = await createGitRepo(sourcesDir, "active-build", "# Active Build\n");
    await writeRepoFile(activeBuild, "TODO.md", "TODO: land the next iteration\n");
    await createGitRepo(sourcesDir, "maintenance-core", "# Maintenance Core\n");
    await createGitRepoWithCommitDate(
      sourcesDir,
      "legacy-archive",
      "# Legacy Archive\n",
      "2025-01-01T12:00:00.000Z"
    );
  }

  if (fixtureName === "lifecycle-spectrum") {
    await createGitRepo(sourcesDir, "discovery-lab", "# Discovery Lab\n");
    await createGitRepo(sourcesDir, "launch-window", "# Launch Window\n");
    await createGitRepo(sourcesDir, "maintenance-service", "# Maintenance Service\n");
    await createGitRepo(sourcesDir, "parked-bet", "# Parked Bet\n");
  }

  if (fixtureName === "signal-quality-spectrum") {
    const richSignals = await createGitRepo(sourcesDir, "rich-signals", "# Rich Signals\n");
    await writeRepoFile(richSignals, "TODO.md", "TODO: tighten the launch path\nFIXME: remove blocker\n");
    await createBranch(richSignals, "experiment-a");
    await createBranch(richSignals, "experiment-b");

    await createGitRepo(sourcesDir, "weak-signals", "# Weak Signals\n");

    await createGitRepo(
      sourcesDir,
      "misleading-signals",
      "# Misleading Signals\n\nThis repo documents TODO and FIXME examples in prose.\n"
    );
  }

  return { decisionRepoDir, sourcesDir };
}
