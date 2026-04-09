import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { basename, join, relative, resolve } from "node:path";
import type {
  DecisionRepoConfig,
  ObservedRepo,
  ObservedStateSnapshot
} from "../contracts/types.ts";

const execFileAsync = promisify(execFile);
const SIGNAL_FILES = ["README.md", "CLAUDE.md", "TODO.md"] as const;

async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function listDirectories(root: string): Promise<string[]> {
  const results: string[] = [];
  const stack = [root];

  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) {
      continue;
    }

    const entries = await readdir(current, { withFileTypes: true });

    if (entries.some((entry) => entry.isDirectory() && entry.name === ".git")) {
      results.push(current);
      continue;
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) {
        continue;
      }

      if (entry.name === "node_modules" || entry.name === ".git") {
        continue;
      }

      stack.push(join(current, entry.name));
    }
  }

  return results;
}

async function runGit(repoRoot: string, ...args: string[]): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync("git", ["-C", repoRoot, ...args]);
    return stdout.trim();
  } catch {
    return null;
  }
}

async function countMarkers(
  repoRoot: string,
  fileNames: readonly string[],
  marker: string
): Promise<number> {
  let count = 0;
  const expression = new RegExp(
    `^\\s*(?:[-*]\\s+|\\d+\\.\\s+|\\[[ xX]\\]\\s+)?${marker}\\b(?:\\s*[:\\-].*)?$`,
    "i"
  );

  for (const fileName of fileNames) {
    const filePath = join(repoRoot, fileName);

    if (!(await pathExists(filePath))) {
      continue;
    }

    const content = await readFile(filePath, "utf8");
    count += content
      .split(/\r?\n/)
      .filter((line) => expression.test(line))
      .length;
  }

  return count;
}

function createRepoId(root: string): string {
  return createHash("sha1").update(root).digest("hex").slice(0, 12);
}

function createRepoKey(
  scanRoot: string,
  repoRoot: string,
  remoteUrl: string | null,
  rootCommit: string | null
): string {
  if (remoteUrl) {
    return `remote:${remoteUrl}`;
  }

  if (rootCommit) {
    return `history:${rootCommit}`;
  }

  return `local:${relative(scanRoot, repoRoot)}`;
}

async function detectProjectType(
  repoRoot: string
): Promise<ObservedRepo["projectType"]> {
  if (await pathExists(join(repoRoot, "package.json"))) {
    return "node";
  }

  if (
    (await pathExists(join(repoRoot, "pyproject.toml"))) ||
    (await pathExists(join(repoRoot, "requirements.txt")))
  ) {
    return "python";
  }

  if (await pathExists(join(repoRoot, "Cargo.toml"))) {
    return "rust";
  }

  if (await pathExists(join(repoRoot, "go.mod"))) {
    return "go";
  }

  return "unknown";
}

async function isWorkingTreeDirty(repoRoot: string): Promise<boolean> {
  const status = await runGit(repoRoot, "status", "--porcelain");
  return Boolean(status);
}

async function inspectRepo(scanRoot: string, repoRoot: string): Promise<ObservedRepo> {
  const [
    lastCommitAt,
    branchesOutput,
    remoteUrl,
    rootCommit,
    isDirty,
    hasReadme,
    hasClaude,
    projectType,
    trackedTodos,
    trackedFixmes
  ] =
    await Promise.all([
      runGit(repoRoot, "log", "-1", "--format=%cI"),
      runGit(repoRoot, "branch", "--format=%(refname:short)"),
      runGit(repoRoot, "remote", "get-url", "origin"),
      runGit(repoRoot, "rev-list", "--max-parents=0", "HEAD"),
      isWorkingTreeDirty(repoRoot),
      pathExists(join(repoRoot, "README.md")),
      pathExists(join(repoRoot, "CLAUDE.md")),
      detectProjectType(repoRoot),
      countMarkers(repoRoot, SIGNAL_FILES, "TODO"),
      countMarkers(repoRoot, SIGNAL_FILES, "FIXME")
    ]);

  const sanitizedRoot = relative(scanRoot, repoRoot) || ".";

  return {
    id: createRepoId(createRepoKey(scanRoot, repoRoot, remoteUrl, rootCommit)),
    name: basename(repoRoot),
    root: sanitizedRoot,
    lastCommitAt,
    branchCount: branchesOutput ? branchesOutput.split("\n").filter(Boolean).length : 0,
    isDirty,
    hasReadme,
    hasClaude,
    projectType,
    todoCount: trackedTodos,
    fixmeCount: trackedFixmes
  };
}

export async function collectObservedState(
  decisionRepoDir: string,
  config: DecisionRepoConfig
): Promise<ObservedStateSnapshot> {
  const repoRoots = new Set<string>();

  for (const configuredRoot of config.scan.roots) {
    const absoluteRoot = resolve(decisionRepoDir, configuredRoot);

    if (!(await pathExists(absoluteRoot))) {
      continue;
    }

    for (const repo of await listDirectories(absoluteRoot)) {
      repoRoots.add(`${absoluteRoot}::${repo}`);
    }
  }

  const repos = await Promise.all(
    [...repoRoots].sort().map((entry) => {
      const [scanRoot, repoRoot] = entry.split("::");
      return inspectRepo(scanRoot, repoRoot);
    })
  );

  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    repoCount: repos.length,
    repos
  };
}

export async function persistObservedState(
  decisionRepoDir: string,
  config: DecisionRepoConfig,
  snapshot: ObservedStateSnapshot
): Promise<string> {
  const timestamp = snapshot.generatedAt.replaceAll(":", "-");
  const currentPath = join(decisionRepoDir, config.paths.observedCurrent);
  const snapshotPath = join(
    decisionRepoDir,
    config.paths.snapshotsDir,
    "observed",
    `${timestamp}.json`
  );

  const payload = JSON.stringify(snapshot, null, 2) + "\n";

  await writeFile(currentPath, payload, "utf8");
  await writeFile(snapshotPath, payload, "utf8");

  return relative(decisionRepoDir, snapshotPath);
}
