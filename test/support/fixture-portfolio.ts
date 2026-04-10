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
  | "signal-quality-spectrum"
  | "momentum-vs-noise"
  | "underspecified-vs-clear";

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

  if (fixtureName === "momentum-vs-noise") {
    const alpha = await createGitRepo(
      sourcesDir,
      "alpha",
      [
        "# Alpha",
        "",
        "Operational release path for the product.",
        "",
        "Status: active",
        "",
        "## Runbook",
        "",
        "Ship the current release safely."
      ].join("\n")
    );
    await writeRepoFile(
      alpha,
      "package.json",
      JSON.stringify(
        {
          name: "alpha",
          version: "0.1.0",
          dependencies: {
            zod: "^3.0.0",
            hono: "^4.0.0"
          },
          devDependencies: {
            typescript: "^5.0.0",
            vitest: "^1.0.0"
          }
        },
        null,
        2
      ) + "\n"
    );
    await writeRepoFile(
      alpha,
      "CLAUDE.md",
      ["Status: active", "Tech stack: Bun, TypeScript", "", "Current release train."].join("\n")
    );
    await mkdir(join(alpha, ".github", "workflows"), { recursive: true });
    await writeRepoFile(alpha, ".github/workflows/ci.yml", "name: ci\n");
    await writeRepoFile(alpha, ".github/workflows/release.yml", "name: release\n");
    await writeRepoFile(alpha, "TODO.md", "TODO: land release checklist\n");
    await execFileAsync("git", ["-C", alpha, "add", "."]);
    await execFileAsync("git", ["-C", alpha, "commit", "-m", "Prepare release path"]);
    await execFileAsync("git", ["-C", alpha, "tag", "v0.1.0"]);

    const beta = await createGitRepo(sourcesDir, "beta", "# Beta\n\nTODO: clean up docs\n");
    await writeRepoFile(beta, "TODO.md", "TODO: follow up later\n");
  }

  if (fixtureName === "underspecified-vs-clear") {
    await createGitRepoWithCommitDate(
      sourcesDir,
      "alpha",
      "# Alpha\n",
      "2025-01-01T12:00:00.000Z"
    );

    const beta = await createGitRepo(
      sourcesDir,
      "beta",
      [
        "# Beta",
        "",
        "Reliable current path for the builder workflow.",
        "",
        "Status: active",
        "",
        "## Runbook",
        "",
        "Keep the current path stable."
      ].join("\n")
    );
    await writeRepoFile(
      beta,
      "package.json",
      JSON.stringify(
        {
          name: "beta",
          version: "0.2.0",
          dependencies: {
            zod: "^3.0.0",
            typescript: "^5.0.0"
          }
        },
        null,
        2
      ) + "\n"
    );
    await mkdir(join(beta, ".github", "workflows"), { recursive: true });
    await writeRepoFile(beta, ".github/workflows/ci.yml", "name: ci\n");
    await execFileAsync("git", ["-C", beta, "add", "."]);
    await execFileAsync("git", ["-C", beta, "commit", "-m", "Add structured context"]);
    await execFileAsync("git", ["-C", beta, "tag", "v0.2.0"]);
  }

  return { decisionRepoDir, sourcesDir };
}
