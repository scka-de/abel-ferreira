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

/** Warning message set when the initial commit is skipped due to an error. */
let _initCommitWarning: string | undefined;

export function getInitCommitWarning(): string | undefined {
  return _initCommitWarning;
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
  await execFileAsync("git", ["-C", resolvedDir, "add", "."]);
  _initCommitWarning = undefined;
  try {
    await execFileAsync("git", [
      "-C", resolvedDir,
      "-c", "commit.gpgsign=false",
      "-c", "user.email=abel-ferreira@users.noreply.github.com",
      "-c", "user.name=abel-ferreira",
      "commit",
      "-m", "chore: init decision repo"
    ]);
  } catch (commitError) {
    // Scaffold already created — commit failure is non-fatal.
    const msg = commitError instanceof Error ? commitError.message : String(commitError);
    _initCommitWarning = `Initial commit failed: ${msg}. You can commit manually with: git -C ${resolvedDir} commit -m "chore: init decision repo"`;
  }

  return resolvedDir;
}
