import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { saveCommand } from "../src/commands/save.ts";
import { initCommand } from "../src/commands/init.ts";

const execFileAsync = promisify(execFile);
const cleanupDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    cleanupDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))
  );
});

async function setupDecisionRepoWithGit(baseDir: string): Promise<string> {
  const decisionRepoDir = join(baseDir, "decision-repo");
  // initCommand now runs git init and creates initial commit automatically
  await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
  // Ensure git user config is set for subsequent commits
  await execFileAsync("git", ["-C", decisionRepoDir, "config", "user.name", "abel-ferreira test"]);
  await execFileAsync("git", ["-C", decisionRepoDir, "config", "user.email", "test@example.com"]);
  return decisionRepoDir;
}

describe("save command", () => {
  test("commits state/ and snapshots/ when there are changes", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-save-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = await setupDecisionRepoWithGit(baseDir);

    // Create a bare remote so push works
    const remoteDir = join(baseDir, "remote.git");
    await execFileAsync("git", ["init", "--bare", remoteDir]);
    await execFileAsync("git", ["-C", decisionRepoDir, "remote", "add", "origin", remoteDir]);
    await execFileAsync("git", ["-C", decisionRepoDir, "push", "-u", "origin", "HEAD"]);

    // Make a change in state/
    await writeFile(
      join(decisionRepoDir, "state/observed/current.json"),
      JSON.stringify({ version: 1, generatedAt: new Date().toISOString(), repoCount: 0, repos: [] }, null, 2) + "\n",
      "utf8"
    );

    const result = await saveCommand.run({
      cwd: decisionRepoDir,
      args: []
    });

    expect(result.ok).toBe(true);
    expect(result.summary).toMatch(/snapshot|saved|committed/i);
  });

  test("returns nothing to save when there are no uncommitted changes", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-save-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = await setupDecisionRepoWithGit(baseDir);

    // No changes — run save directly
    const result = await saveCommand.run({
      cwd: decisionRepoDir,
      args: []
    });

    expect(result.ok).toBe(true);
    expect(result.summary).toContain("nothing to save");
  });

  test("returns ok:false with clear message when there is no remote", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-save-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = await setupDecisionRepoWithGit(baseDir);

    // No remote — make a change so commit is attempted, then push will fail
    await writeFile(
      join(decisionRepoDir, "state/observed/current.json"),
      JSON.stringify({ version: 1, generatedAt: new Date().toISOString(), repoCount: 0, repos: [] }, null, 2) + "\n",
      "utf8"
    );

    const result = await saveCommand.run({
      cwd: decisionRepoDir,
      args: []
    });

    // No remote configured, push should fail with a clear message
    expect(result.ok).toBe(false);
    expect(result.summary.toLowerCase()).toMatch(/remote|push/i);
  });
});
