import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { DecisionRepoConfig } from "../contracts/types.ts";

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

export async function createDecisionRepo(targetDir: string): Promise<string> {
  const resolvedDir = resolve(targetDir);

  await mkdir(resolvedDir, { recursive: true });

  const entries = await readdir(resolvedDir);
  if (entries.length > 0) {
    throw new Error("Target directory must be empty or not exist yet.");
  }

  for (const dir of REPO_DIRS) {
    await mkdir(join(resolvedDir, dir), { recursive: true });
  }

  for (const file of CURRENT_FILES) {
    await writeFile(join(resolvedDir, file), createEmptyStateFileContents(), "utf8");
  }

  await writeFile(
    join(resolvedDir, "abel-ferreira.config.json"),
    JSON.stringify(createConfig(), null, 2) + "\n",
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
      "init -> scan -> decide -> approve -> build",
      "```",
      ""
    ].join("\n"),
    "utf8"
  );

  return resolvedDir;
}
