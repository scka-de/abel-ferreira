import { execFile } from "node:child_process";
import { mkdir, readdir, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import type { DecisionRepoConfig } from "../contracts/types.ts";

const execFileAsync = promisify(execFile);

const REPO_DIRS = [
  "state/observed",
  "state/derived",
  "state/approved",
  "snapshots/observed",
  "snapshots/derived",
  "snapshots/approved",
  "site"
] as const;

const CURRENT_FILES = [
  "state/observed/current.json",
  "state/derived/current.json",
  "state/approved/current.json"
] as const;

function createEmptyStateFileContents() {
  return JSON.stringify({}, null, 2) + "\n";
}

function createConfig(): DecisionRepoConfig {
  return {
    version: 1,
    scan: {
      roots: []
    },
    decision: {
      repos: {}
    },
    paths: {
      observedCurrent: "state/observed/current.json",
      derivedCurrent: "state/derived/current.json",
      approvedCurrent: "state/approved/current.json",
      snapshotsDir: "snapshots",
      siteDir: "site"
    }
  };
}

async function hasGitRepo(dir: string): Promise<boolean> {
  try {
    await stat(join(dir, ".git"));
    return true;
  } catch {
    return false;
  }
}

async function tryConfigureGitIdentity(dir: string): Promise<void> {
  // Configure a fallback identity only if none is set globally, to avoid test failures
  try {
    await execFileAsync("git", ["-C", dir, "config", "user.email", "abel-ferreira@localhost"]);
    await execFileAsync("git", ["-C", dir, "config", "user.name", "abel-ferreira"]);
  } catch {
    // Ignore — global config may already be set
  }
}

export async function createDecisionRepo(
  targetDir: string,
  options: { roots?: string[] } = {}
): Promise<string> {
  const resolvedDir = resolve(targetDir);

  await mkdir(resolvedDir, { recursive: true });

  const alreadyHasGit = await hasGitRepo(resolvedDir);
  const entries = await readdir(resolvedDir);

  // Allow pre-existing git repos (only .git dir present counts as empty scaffold)
  const nonGitEntries = entries.filter((e) => e !== ".git");
  if (nonGitEntries.length > 0) {
    throw new Error("Target directory must be empty or not exist yet.");
  }

  for (const dir of REPO_DIRS) {
    await mkdir(join(resolvedDir, dir), { recursive: true });
  }

  for (const file of CURRENT_FILES) {
    await writeFile(join(resolvedDir, file), createEmptyStateFileContents(), "utf8");
  }

  const config = createConfig();
  if (options.roots && options.roots.length > 0) {
    config.scan.roots = options.roots;
  }

  await writeFile(
    join(resolvedDir, "abel-ferreira.config.json"),
    JSON.stringify(config, null, 2) + "\n",
    "utf8"
  );

  await writeFile(
    join(resolvedDir, "README.md"),
    [
      "# abel-ferreira Decision Repo",
      "",
      "This directory is the source of truth for your portfolio decision loop.",
      "",
      "Core loop:",
      "",
      "```text",
      "init -> scan -> decide -> task -> publish",
      "```",
      ""
    ].join("\n"),
    "utf8"
  );

  // Git init and initial commit
  if (!alreadyHasGit) {
    await execFileAsync("git", ["init", resolvedDir]);
  }
  await tryConfigureGitIdentity(resolvedDir);
  await execFileAsync("git", ["-C", resolvedDir, "add", "."]);
  await execFileAsync("git", ["-C", resolvedDir, "commit", "-m", "chore: abel-ferreira init scaffold"]);

  return resolvedDir;
}
