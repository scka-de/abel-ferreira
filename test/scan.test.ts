import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { initCommand } from "../src/commands/init.ts";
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
  await execFileAsync("git", ["-C", repoDir, "config", "user.name", "abel-ferreira test"]);
  await execFileAsync("git", ["-C", repoDir, "config", "user.email", "test@example.com"]);
  await writeFile(join(repoDir, "README.md"), readmeContent, "utf8");
  await execFileAsync("git", ["-C", repoDir, "add", "README.md"]);
  await execFileAsync("git", ["-C", repoDir, "commit", "-m", "Initial commit"]);

  return repoDir;
}

async function writeRepoFile(repoDir: string, relativePath: string, content: string): Promise<void> {
  await writeFile(join(repoDir, relativePath), content, "utf8");
}

async function commitAll(repoDir: string, message: string): Promise<void> {
  await execFileAsync("git", ["-C", repoDir, "add", "."]);
  await execFileAsync("git", ["-C", repoDir, "commit", "-m", message]);
}

async function createTag(repoDir: string, tagName: string): Promise<void> {
  await execFileAsync("git", ["-C", repoDir, "tag", tagName]);
}

async function createDecisionRepoConfig(decisionRepoDir: string, roots: string[]): Promise<void> {
  await writeFile(
    join(decisionRepoDir, "abel-ferreira.config.json"),
    JSON.stringify(
      {
        version: 1,
        scan: {
          roots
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

describe("scan command", () => {
  test("collects observed state from configured repo roots", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-scan-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await createGitRepo(sourcesDir, "alpha", "# Alpha\n\nTODO: ship\nFIXME: polish\n");
    await createGitRepo(sourcesDir, "beta", "# Beta\n\nTODO: revisit\n");

    await createDecisionRepoConfig(decisionRepoDir, ["../sources"]);

    const result = await scanCommand.run({
      cwd: decisionRepoDir,
      args: []
    });

    expect(result.ok).toBe(true);
    expect(result.summary).toContain("Scanned 2 repos");

    const observedCurrent = JSON.parse(
      await readFile(join(decisionRepoDir, "state/observed/current.json"), "utf8")
    );

    expect(observedCurrent.repoCount).toBe(2);
    expect(observedCurrent.repos.map((repo: { name: string }) => repo.name)).toEqual([
      "alpha",
      "beta"
    ]);
    expect(observedCurrent.repos[0].description).toBe("TODO: ship");
    expect(observedCurrent.repos[0].commitActivity.last30d).toBeGreaterThanOrEqual(1);
    expect(observedCurrent.repos[0].workflowCount).toBe(0);
    expect(observedCurrent.repos[0].workflowNames).toEqual([]);
    expect(observedCurrent.repos[0].workflowSignals).toEqual([]);
    expect(observedCurrent.repos[0].todoCount).toBe(1);
    expect(observedCurrent.repos[0].root).toBe("alpha");
  });

  test.skipIf(process.platform === "win32")("preserves configured roots and repo names containing double colons", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-scan-"));
    cleanupDirs.push(baseDir);
    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources::portfolio");
    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await createGitRepo(sourcesDir, "alpha::experiment", "# Alpha\n\nTODO: ship\n");
    await createDecisionRepoConfig(decisionRepoDir, ["../sources::portfolio", "../sources::portfolio"]);

    const result = await scanCommand.run({ cwd: decisionRepoDir, args: [] });
    expect(result.ok).toBe(true);
    const observed = JSON.parse(await readFile(join(decisionRepoDir, "state/observed/current.json"), "utf8"));
    expect(observed.repoCount).toBe(1);
    expect(observed.repos[0].name).toBe("alpha::experiment");
    expect(observed.repos[0].root).toBe("alpha::experiment");
    expect(observed.repos[0].todoCount).toBe(1);
    expect(observed.repos[0].lastCommitAt).not.toBeNull();
  });

  test("accepts an explicit decision repo path", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-scan-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await createGitRepo(sourcesDir, "alpha", "# Alpha\n");

    await createDecisionRepoConfig(decisionRepoDir, ["../sources"]);

    const result = await scanCommand.run({
      cwd: baseDir,
      args: ["decision-repo"]
    });

    expect(result.ok).toBe(true);
    expect(result.summary).toContain("Scanned 1 repos");
  });

  test("does not persist absolute local paths in observed state", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-scan-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await createGitRepo(sourcesDir, "alpha", "# Alpha\n");

    await createDecisionRepoConfig(decisionRepoDir, ["../sources"]);

    await scanCommand.run({
      cwd: decisionRepoDir,
      args: []
    });

    const observedCurrent = await readFile(
      join(decisionRepoDir, "state/observed/current.json"),
      "utf8"
    );

    expect(observedCurrent).not.toContain(baseDir);
    expect(observedCurrent).not.toContain("/Users/");
  });

  test("keeps repo id stable when the same git history is moved to another directory", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-scan-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");
    const movedSourcesDir = join(baseDir, "moved-sources");

    await mkdir(sourcesDir, { recursive: true });
    await mkdir(movedSourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });

    const originalRepo = await createGitRepo(sourcesDir, "alpha", "# Alpha\n");
    await createDecisionRepoConfig(decisionRepoDir, ["../sources"]);
    await scanCommand.run({ cwd: decisionRepoDir, args: [] });

    const firstObserved = JSON.parse(
      await readFile(join(decisionRepoDir, "state/observed/current.json"), "utf8")
    );
    const firstId = firstObserved.repos[0].id;

    const movedRepo = join(movedSourcesDir, "alpha");
    await execFileAsync("cp", ["-R", originalRepo, movedRepo]);

    await createDecisionRepoConfig(decisionRepoDir, ["../moved-sources"]);
    await scanCommand.run({ cwd: decisionRepoDir, args: [] });

    const secondObserved = JSON.parse(
      await readFile(join(decisionRepoDir, "state/observed/current.json"), "utf8")
    );
    const secondId = secondObserved.repos[0].id;

    expect(secondId).toBe(firstId);
  });

  test("captures dirty state, project type, and task markers across tracked files", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-scan-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    const repoDir = await createGitRepo(sourcesDir, "alpha", "# Alpha\n");

    await writeRepoFile(repoDir, "package.json", '{ "name": "alpha" }\n');
    await writeRepoFile(repoDir, "CLAUDE.md", "TODO: tighten the release loop\n");

    await createDecisionRepoConfig(decisionRepoDir, ["../sources"]);
    await scanCommand.run({
      cwd: decisionRepoDir,
      args: []
    });

    const observedCurrent = JSON.parse(
      await readFile(join(decisionRepoDir, "state/observed/current.json"), "utf8")
    );
    const repo = observedCurrent.repos[0];

    expect(repo.projectType).toBe("node");
    expect(repo.primaryLanguage).toBe("javascript");
    expect(repo.isDirty).toBe(true);
    expect(repo.todoCount).toBe(1);
  });

  test("extracts repo description, activity, tag, dependencies, and structured CLAUDE metadata", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-scan-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    const repoDir = await createGitRepo(
      sourcesDir,
      "alpha",
      [
        "# Alpha",
        "",
        "Portfolio decision engine for multi-repo builders.",
        "",
        "Status: warming",
        "",
        "## Current Focus",
        "",
        "Keep the recommendation engine trustworthy."
      ].join("\n")
    );

    await writeRepoFile(
      repoDir,
      "package.json",
      JSON.stringify(
        {
          name: "alpha",
          description: "Decision support for builders",
          dependencies: {
            zod: "^3.0.0"
          },
          devDependencies: {
            typescript: "^5.0.0"
          }
        },
        null,
        2
      ) + "\n"
    );
    await writeRepoFile(repoDir, "tsconfig.json", '{ "compilerOptions": {} }\n');
    await mkdir(join(repoDir, ".github", "workflows"), { recursive: true });
    await writeRepoFile(
      repoDir,
      ".github/workflows/ci.yml",
      ["name: ci", "on: push", "jobs:", "  test:", "    runs-on: ubuntu-latest"].join("\n")
    );
    await writeRepoFile(
      repoDir,
      ".github/workflows/release.yml",
      ["name: release", "on: workflow_dispatch", "jobs:", "  publish:", "    runs-on: ubuntu-latest"].join("\n")
    );
    await writeRepoFile(
      repoDir,
      "CLAUDE.md",
      [
        "# Claude Notes",
        "",
        "Decision repo for portfolio-level prioritization.",
        "",
        "Status: active",
        "Tech stack: Bun, TypeScript, HTML",
        "",
        "TODO: tighten loop"
      ].join("\n")
    );
    await commitAll(repoDir, "Add scanner metadata fixtures");
    await createTag(repoDir, "v0.1.0");

    await createDecisionRepoConfig(decisionRepoDir, ["../sources"]);
    await scanCommand.run({ cwd: decisionRepoDir, args: [] });

    const observedCurrent = JSON.parse(
      await readFile(join(decisionRepoDir, "state/observed/current.json"), "utf8")
    );
    const repo = observedCurrent.repos[0];

    expect(repo.description).toBe("Decision support for builders");
    expect(repo.manifestVersion).toBeNull();
    expect(repo.primaryLanguage).toBe("typescript");
    expect(repo.readmeSummary).toBe("Portfolio decision engine for multi-repo builders.");
    expect(repo.readmeHeadings).toEqual(["Current Focus"]);
    expect(repo.readmeStatus).toBe("warming");
    expect(repo.claudeSummary).toBe("Decision repo for portfolio-level prioritization.");
    expect(repo.claudeStatus).toBe("active");
    expect(repo.claudeTechStack).toEqual(["Bun", "TypeScript", "HTML"]);
    expect(repo.dependencies).toEqual(["typescript", "zod"]);
    expect(repo.latestTag).toBe("v0.1.0");
    expect(repo.hasGitHubWorkflows).toBe(true);
    expect(repo.workflowCount).toBe(2);
    expect(repo.workflowNames).toEqual(["ci", "release"]);
    expect(repo.workflowSignals).toEqual(["ci", "release"]);
    expect(repo.commitActivity.last7d).toBeGreaterThanOrEqual(2);
    expect(repo.commitActivity.last30d).toBeGreaterThanOrEqual(repo.commitActivity.last7d);
    expect(repo.commitActivity.last90d).toBeGreaterThanOrEqual(repo.commitActivity.last30d);
  });

  test("extracts dependencies and primary language across common manifest ecosystems", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-scan-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });

    const pythonRepo = await createGitRepo(sourcesDir, "python-app", "# Python App\n");
    await writeRepoFile(
      pythonRepo,
      "pyproject.toml",
      [
        "[project]",
        'version = "0.3.0"',
        'dependencies = [',
        '  "fastapi>=0.100",',
        '  "uvicorn>=0.30"',
        "]"
      ].join("\n")
    );
    await commitAll(pythonRepo, "Add python manifest");

    const rustRepo = await createGitRepo(sourcesDir, "rust-core", "# Rust Core\n");
    await writeRepoFile(
      rustRepo,
      "Cargo.toml",
      [
        "[package]",
        'name = "rust-core"',
        'version = "0.1.0"',
        "",
        "[dependencies]",
        'serde = "1"',
        'tokio = { version = "1" }'
      ].join("\n")
    );
    await commitAll(rustRepo, "Add cargo manifest");

    const goRepo = await createGitRepo(sourcesDir, "go-worker", "# Go Worker\n");
    await writeRepoFile(
      goRepo,
      "go.mod",
      [
        "module example.com/go-worker",
        "",
        "go 1.22",
        "",
        "require (",
        "  github.com/gin-gonic/gin v1.10.0",
        "  golang.org/x/sync v0.7.0",
        ")"
      ].join("\n")
    );
    await commitAll(goRepo, "Add go manifest");

    await createDecisionRepoConfig(decisionRepoDir, ["../sources"]);
    await scanCommand.run({ cwd: decisionRepoDir, args: [] });

    const observedCurrent = JSON.parse(
      await readFile(join(decisionRepoDir, "state/observed/current.json"), "utf8")
    );

    const python = observedCurrent.repos.find((repo: { name: string }) => repo.name === "python-app");
    const rust = observedCurrent.repos.find((repo: { name: string }) => repo.name === "rust-core");
    const go = observedCurrent.repos.find((repo: { name: string }) => repo.name === "go-worker");

    expect(python.primaryLanguage).toBe("python");
    expect(python.manifestVersion).toBe("0.3.0");
    expect(python.dependencies).toEqual(["fastapi", "uvicorn"]);
    expect(rust.primaryLanguage).toBe("rust");
    expect(rust.manifestVersion).toBe("0.1.0");
    expect(rust.dependencies).toEqual(["serde", "tokio"]);
    expect(go.primaryLanguage).toBe("go");
    expect(go.manifestVersion).toBe("example.com/go-worker");
    expect(go.dependencies).toEqual(["github.com/gin-gonic/gin", "golang.org/x/sync"]);
  });

  test("classifies workflow intent from local workflow filenames", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-scan-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    const repoDir = await createGitRepo(sourcesDir, "alpha", "# Alpha\n");

    await mkdir(join(repoDir, ".github", "workflows"), { recursive: true });
    await writeRepoFile(repoDir, ".github/workflows/test-and-lint.yml", "name: test-and-lint\n");
    await writeRepoFile(repoDir, ".github/workflows/deploy-pages.yml", "name: deploy-pages\n");
    await writeRepoFile(repoDir, ".github/workflows/publish-release.yml", "name: publish-release\n");
    await commitAll(repoDir, "Add workflows");

    await createDecisionRepoConfig(decisionRepoDir, ["../sources"]);
    await scanCommand.run({ cwd: decisionRepoDir, args: [] });

    const observedCurrent = JSON.parse(
      await readFile(join(decisionRepoDir, "state/observed/current.json"), "utf8")
    );
    const repo = observedCurrent.repos[0];

    expect(repo.workflowCount).toBe(3);
    expect(repo.workflowSignals).toEqual(["ci", "deploy", "lint", "release"]);
  });

  test("does not count prose mentions of TODO and FIXME as structured task markers", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-scan-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    const repoDir = await createGitRepo(
      sourcesDir,
      "alpha",
      "# Alpha\n\nThis guide explains when TODO and FIXME labels are useful in examples.\n"
    );

    await writeRepoFile(
      repoDir,
      "CLAUDE.md",
      "Use TODO markers carefully and do not treat every FIXME mention as work.\n"
    );

    await createDecisionRepoConfig(decisionRepoDir, ["../sources"]);
    await scanCommand.run({
      cwd: decisionRepoDir,
      args: []
    });

    const observedCurrent = JSON.parse(
      await readFile(join(decisionRepoDir, "state/observed/current.json"), "utf8")
    );
    const repo = observedCurrent.repos[0];

    expect(repo.todoCount).toBe(0);
    expect(repo.fixmeCount).toBe(0);
  });
});
