import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { basename, join, parse, relative, resolve } from "node:path";
import type {
  DecisionRepoConfig,
  ObservedRepo,
  ObservedStateSnapshot
} from "../contracts/types.ts";

const execFileAsync = promisify(execFile);
const SIGNAL_FILES = ["README.md", "CLAUDE.md", "TODO.md"] as const;
const README_HEADLINE_PATTERN = /^#\s+/;
const README_STATUS_PATTERN = /^(?:status|state):\s*(.+)$/im;
const CLAUDE_STATUS_PATTERN = /^status:\s*(.+)$/im;
const CLAUDE_TECH_STACK_PATTERN = /^tech stack:\s*(.+)$/im;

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

async function readTextFileIfPresent(path: string): Promise<string | null> {
  if (!(await pathExists(path))) {
    return null;
  }

  return readFile(path, "utf8");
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

async function detectPrimaryLanguage(
  repoRoot: string,
  projectType: ObservedRepo["projectType"]
): Promise<string> {
  if (projectType === "node") {
    if ((await pathExists(join(repoRoot, "tsconfig.json"))) || (await pathExists(join(repoRoot, "bunfig.toml")))) {
      return "typescript";
    }

    return "javascript";
  }

  if (projectType === "python") {
    return "python";
  }

  if (projectType === "rust") {
    return "rust";
  }

  if (projectType === "go") {
    return "go";
  }

  return "unknown";
}

async function isWorkingTreeDirty(repoRoot: string): Promise<boolean> {
  const status = await runGit(repoRoot, "status", "--porcelain");
  return Boolean(status);
}

function extractReadmeSummary(readme: string | null): string | null {
  if (!readme) {
    return null;
  }

  const lines = readme
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  for (const line of lines) {
    if (README_HEADLINE_PATTERN.test(line)) {
      continue;
    }

    return line.slice(0, 280);
  }

  return null;
}

function extractReadmeHeadings(readme: string | null): string[] {
  if (!readme) {
    return [];
  }

  return readme
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^##+\s+/.test(line))
    .map((line) => line.replace(/^##+\s+/, "").trim())
    .filter(Boolean)
    .slice(0, 8);
}

function extractReadmeStatus(readme: string | null): string | null {
  if (!readme) {
    return null;
  }

  return readme.match(README_STATUS_PATTERN)?.[1]?.trim() || null;
}

function extractPackageJsonDescription(packageJson: string | null): string | null {
  if (!packageJson) {
    return null;
  }

  try {
    const parsed = JSON.parse(packageJson) as { description?: string };
    return parsed.description?.trim() || null;
  } catch {
    return null;
  }
}

function extractManifestVersion(
  projectType: ObservedRepo["projectType"],
  packageJson: string | null,
  pyproject: string | null,
  cargoToml: string | null,
  goMod: string | null
): string | null {
  try {
    if (projectType === "node" && packageJson) {
      const parsed = JSON.parse(packageJson) as { version?: string };
      return parsed.version?.trim() || null;
    }

    if (projectType === "python" && pyproject) {
      const match = pyproject.match(/^version\s*=\s*"([^"]+)"$/m);
      return match?.[1]?.trim() || null;
    }

    if (projectType === "rust" && cargoToml) {
      const match = cargoToml.match(/^version\s*=\s*"([^"]+)"$/m);
      return match?.[1]?.trim() || null;
    }

    if (projectType === "go" && goMod) {
      const match = goMod.match(/^module\s+(.+)$/m);
      return match?.[1]?.trim() || null;
    }
  } catch {
    return null;
  }

  return null;
}

function extractClaudeStatus(claude: string | null): string | null {
  if (!claude) {
    return null;
  }

  return claude.match(CLAUDE_STATUS_PATTERN)?.[1]?.trim() || null;
}

function extractClaudeSummary(claude: string | null): string | null {
  if (!claude) {
    return null;
  }

  const lines = claude
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  for (const line of lines) {
    if (
      /^#/.test(line) ||
      CLAUDE_STATUS_PATTERN.test(line) ||
      CLAUDE_TECH_STACK_PATTERN.test(line) ||
      /^(?:[-*]\s+|\d+\.\s+|\[[ xX]\]\s+)/.test(line) ||
      /^(?:TODO|FIXME)\b/i.test(line)
    ) {
      continue;
    }

    return line.slice(0, 280);
  }

  return null;
}

function extractClaudeTechStack(claude: string | null): string[] {
  if (!claude) {
    return [];
  }

  const raw = claude.match(CLAUDE_TECH_STACK_PATTERN)?.[1];
  if (!raw) {
    return [];
  }

  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .slice(0, 12);
}

function readPackageDependencies(packageJson: string | null): string[] {
  if (!packageJson) {
    return [];
  }

  try {
    const parsed = JSON.parse(packageJson) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
    };

    return [...new Set([
      ...Object.keys(parsed.dependencies ?? {}),
      ...Object.keys(parsed.devDependencies ?? {}),
      ...Object.keys(parsed.peerDependencies ?? {})
    ])].sort();
  } catch {
    return [];
  }
}

function readRequirementsDependencies(requirements: string | null): string[] {
  if (!requirements) {
    return [];
  }

  return [...new Set(requirements
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => Boolean(line) && !line.startsWith("#"))
    .map((line) => line.split(/[<>=~!\[]/, 1)[0]?.trim())
    .filter((line): line is string => Boolean(line))
  )].sort();
}

function readPyprojectDependencies(pyproject: string | null): string[] {
  if (!pyproject) {
    return [];
  }

  const arrayMatch = pyproject.match(/dependencies\s*=\s*\[((?:.|\n)*?)\]/m);
  if (!arrayMatch) {
    return [];
  }

  return [...new Set(arrayMatch[1]
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.replace(/["',]/g, "").trim())
    .map((line) => line.split(/[<>=~!\[]/, 1)[0]?.trim())
    .filter((line): line is string => Boolean(line))
  )].sort();
}

function readCargoDependencies(cargoToml: string | null): string[] {
  if (!cargoToml) {
    return [];
  }

  const dependencies: string[] = [];
  let inDependenciesSection = false;

  for (const rawLine of cargoToml.split(/\r?\n/)) {
    const line = rawLine.trim();

    if (!line || line.startsWith("#")) {
      continue;
    }

    if (line === "[dependencies]") {
      inDependenciesSection = true;
      continue;
    }

    if (inDependenciesSection && line.startsWith("[")) {
      break;
    }

    if (!inDependenciesSection) {
      continue;
    }

    const dependency = line.split("=")[0]?.trim();
    if (dependency) {
      dependencies.push(dependency);
    }
  }

  return [...new Set(dependencies)].sort();
}

function readGoDependencies(goMod: string | null): string[] {
  if (!goMod) {
    return [];
  }

  const dependencies: string[] = [];
  let inRequireBlock = false;

  for (const rawLine of goMod.split(/\r?\n/)) {
    const line = rawLine.trim();

    if (!line || line.startsWith("//")) {
      continue;
    }

    if (line === "require (") {
      inRequireBlock = true;
      continue;
    }

    if (inRequireBlock && line === ")") {
      inRequireBlock = false;
      continue;
    }

    if (line.startsWith("require ")) {
      const dependency = line.replace(/^require\s+/, "").split(/\s+/, 1)[0];
      if (dependency) {
        dependencies.push(dependency);
      }
      continue;
    }

    if (inRequireBlock) {
      const dependency = line.split(/\s+/, 1)[0];
      if (dependency) {
        dependencies.push(dependency);
      }
    }
  }

  return [...new Set(dependencies)].sort();
}

function mergeDependencies(...groups: string[][]): string[] {
  return [...new Set(groups.flat())].sort();
}

async function listWorkflowFiles(repoRoot: string): Promise<string[]> {
  const workflowsDir = join(repoRoot, ".github", "workflows");

  if (!(await pathExists(workflowsDir))) {
    return [];
  }

  try {
    const entries = await readdir(workflowsDir, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile() && (entry.name.endsWith(".yml") || entry.name.endsWith(".yaml")))
      .map((entry) => entry.name)
      .sort();
  } catch {
    return [];
  }
}

function extractWorkflowNames(workflowFiles: string[]): string[] {
  return workflowFiles
    .map((fileName) => parse(fileName).name)
    .filter(Boolean)
    .slice(0, 12);
}

function extractWorkflowSignals(workflowFiles: string[]): string[] {
  const signals = new Set<string>();

  for (const fileName of workflowFiles) {
    const lower = fileName.toLowerCase();

    if (lower.includes("ci") || lower.includes("test") || lower.includes("checks")) {
      signals.add("ci");
    }

    if (lower.includes("release") || lower.includes("publish")) {
      signals.add("release");
    }

    if (lower.includes("deploy") || lower.includes("pages")) {
      signals.add("deploy");
    }

    if (lower.includes("lint")) {
      signals.add("lint");
    }
  }

  return [...signals].sort();
}

async function countCommitsSince(repoRoot: string, since: string): Promise<number> {
  const output = await runGit(repoRoot, "rev-list", "--count", `--since=${since}`, "HEAD");
  const parsed = Number(output ?? "0");
  return Number.isFinite(parsed) ? parsed : 0;
}

async function inspectRepo(scanRoot: string, repoRoot: string): Promise<ObservedRepo> {
  const projectType = await detectProjectType(repoRoot);
  const [
    lastCommitAt,
    branchesOutput,
    remoteUrl,
    rootCommit,
    latestTag,
    isDirty,
    workflowFiles,
    hasReadme,
    hasClaude,
    primaryLanguage,
    trackedTodos,
    trackedFixmes,
    readmeContent,
    claudeContent,
    packageJsonContent,
    pyprojectContent,
    requirementsContent,
    cargoTomlContent,
    goModContent,
    commitsLast7d,
    commitsLast30d,
    commitsLast90d
  ] =
    await Promise.all([
      runGit(repoRoot, "log", "-1", "--format=%cI"),
      runGit(repoRoot, "branch", "--format=%(refname:short)"),
      runGit(repoRoot, "remote", "get-url", "origin"),
      runGit(repoRoot, "rev-list", "--max-parents=0", "HEAD"),
      runGit(repoRoot, "describe", "--tags", "--abbrev=0"),
      isWorkingTreeDirty(repoRoot),
      listWorkflowFiles(repoRoot),
      pathExists(join(repoRoot, "README.md")),
      pathExists(join(repoRoot, "CLAUDE.md")),
      detectPrimaryLanguage(repoRoot, projectType),
      countMarkers(repoRoot, SIGNAL_FILES, "TODO"),
      countMarkers(repoRoot, SIGNAL_FILES, "FIXME"),
      readTextFileIfPresent(join(repoRoot, "README.md")),
      readTextFileIfPresent(join(repoRoot, "CLAUDE.md")),
      readTextFileIfPresent(join(repoRoot, "package.json")),
      readTextFileIfPresent(join(repoRoot, "pyproject.toml")),
      readTextFileIfPresent(join(repoRoot, "requirements.txt")),
      readTextFileIfPresent(join(repoRoot, "Cargo.toml")),
      readTextFileIfPresent(join(repoRoot, "go.mod")),
      countCommitsSince(repoRoot, "7 days ago"),
      countCommitsSince(repoRoot, "30 days ago"),
      countCommitsSince(repoRoot, "90 days ago")
    ]);

  const sanitizedRoot = relative(scanRoot, repoRoot) || ".";
  const description = extractPackageJsonDescription(packageJsonContent) ?? extractReadmeSummary(readmeContent);
  const manifestVersion = extractManifestVersion(
    projectType,
    packageJsonContent,
    pyprojectContent,
    cargoTomlContent,
    goModContent
  );
  const dependencies = mergeDependencies(
    readPackageDependencies(packageJsonContent),
    readPyprojectDependencies(pyprojectContent),
    readRequirementsDependencies(requirementsContent),
    readCargoDependencies(cargoTomlContent),
    readGoDependencies(goModContent)
  );

  return {
    id: createRepoId(createRepoKey(scanRoot, repoRoot, remoteUrl, rootCommit)),
    name: basename(repoRoot),
    root: sanitizedRoot,
    description,
    manifestVersion,
    lastCommitAt,
    commitActivity: {
      last7d: commitsLast7d,
      last30d: commitsLast30d,
      last90d: commitsLast90d
    },
    latestTag,
    branchCount: branchesOutput ? branchesOutput.split("\n").filter(Boolean).length : 0,
    isDirty,
    hasGitHubWorkflows: workflowFiles.length > 0,
    workflowCount: workflowFiles.length,
    workflowNames: extractWorkflowNames(workflowFiles),
    workflowSignals: extractWorkflowSignals(workflowFiles),
    hasReadme,
    hasClaude,
    readmeSummary: extractReadmeSummary(readmeContent),
    readmeHeadings: extractReadmeHeadings(readmeContent),
    readmeStatus: extractReadmeStatus(readmeContent),
    claudeSummary: extractClaudeSummary(claudeContent),
    claudeStatus: extractClaudeStatus(claudeContent),
    claudeTechStack: extractClaudeTechStack(claudeContent),
    dependencies,
    primaryLanguage,
    projectType,
    todoCount: trackedTodos,
    fixmeCount: trackedFixmes
  };
}

export async function collectObservedState(
  decisionRepoDir: string,
  config: DecisionRepoConfig
): Promise<ObservedStateSnapshot> {
  const repoRoots = new Map<string, { scanRoot: string; repoRoot: string }>();

  for (const configuredRoot of config.scan.roots) {
    const absoluteRoot = resolve(decisionRepoDir, configuredRoot);

    if (!(await pathExists(absoluteRoot))) {
      continue;
    }

    for (const repo of await listDirectories(absoluteRoot)) {
      // Keep paths structured: "::" is valid in a directory name on Unix.
      repoRoots.set(JSON.stringify([absoluteRoot, repo]), { scanRoot: absoluteRoot, repoRoot: repo });
    }
  }

  const repos = await Promise.all(
    [...repoRoots.values()]
      .sort((a, b) => {
        const left = `${a.scanRoot}::${a.repoRoot}`;
        const right = `${b.scanRoot}::${b.repoRoot}`;
        return left < right ? -1 : left > right ? 1 : 0;
      })
      .map(({ scanRoot, repoRoot }) => inspectRepo(scanRoot, repoRoot))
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
