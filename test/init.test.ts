import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { initCommand } from "../src/commands/init.ts";

const execFileAsync = promisify(execFile);

const cleanupDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    cleanupDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))
  );
});

describe("init command", () => {
  test("creates the decision repo scaffold in a new child directory", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-init-"));
    cleanupDirs.push(baseDir);

    const result = await initCommand.run({
      cwd: baseDir,
      args: ["decision-repo"]
    });

    expect(result.ok).toBe(true);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const config = await readFile(join(decisionRepoDir, "abel-ferreira.config.json"), "utf8");
    const observedCurrent = await readFile(
      join(decisionRepoDir, "state/observed/current.json"),
      "utf8"
    );

    expect(config).toContain('"version": 1');
    expect(config).toContain('"roots": []');
    expect(observedCurrent).toBe("{}\n");
  });

  test("rejects a non-empty target directory", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-init-"));
    cleanupDirs.push(baseDir);

    await Bun.write(join(baseDir, "existing.txt"), "occupied\n");

    const result = await initCommand.run({
      cwd: baseDir,
      args: []
    });

    expect(result.ok).toBe(false);
    expect(result.summary).toContain("Target directory must be empty");
  });

  test("runs git init in the decision repo directory", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-init-"));
    cleanupDirs.push(baseDir);

    const result = await initCommand.run({
      cwd: baseDir,
      args: ["decision-repo"]
    });

    expect(result.ok).toBe(true);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const gitDir = await stat(join(decisionRepoDir, ".git")).catch(() => null);
    expect(gitDir).not.toBeNull();
  });

  test("--repos <path> writes roots to config", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-init-"));
    cleanupDirs.push(baseDir);

    const result = await initCommand.run({
      cwd: baseDir,
      args: ["decision-repo", "--repos", "../Projects"]
    });

    expect(result.ok).toBe(true);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const configRaw = await readFile(join(decisionRepoDir, "abel-ferreira.config.json"), "utf8");
    const config = JSON.parse(configRaw);

    expect(config.scan.roots).toContain("../Projects");
  });

  test("creates initial git commit with scaffold files", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-init-"));
    cleanupDirs.push(baseDir);

    const result = await initCommand.run({
      cwd: baseDir,
      args: ["decision-repo"]
    });

    expect(result.ok).toBe(true);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const { stdout } = await execFileAsync("git", ["-C", decisionRepoDir, "log", "--oneline"]);
    expect(stdout.trim()).toBeTruthy();
  });

  test("does not fail if git repo already exists in target directory", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-init-"));
    cleanupDirs.push(baseDir);

    // Pre-init git in a fresh dir
    const preDir = join(baseDir, "pre-existing");
    const { mkdir } = await import("node:fs/promises");
    await mkdir(preDir);
    await execFileAsync("git", ["init", preDir]);
    await execFileAsync("git", ["-C", preDir, "config", "user.name", "test"]);
    await execFileAsync("git", ["-C", preDir, "config", "user.email", "test@example.com"]);

    // Run init inside the already-git-initialised empty dir — should not fail
    const result = await initCommand.run({
      cwd: baseDir,
      args: ["pre-existing"]
    });

    // The directory already exists but is empty (except .git), so init should succeed
    // Actually — .git is there so the entries will include it — let's test that .git presence doesn't break things
    // The current impl rejects non-empty dirs, and .git counts. This test documents the expected new behavior.
    // After our enhancement: when .git exists but no scaffold, it should succeed.
    expect(result.ok).toBe(true);
  });
});
