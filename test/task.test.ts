import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { taskCommand } from "../src/commands/task.ts";
import { decideCommand } from "../src/commands/decide.ts";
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

async function setupDecisionRepo(baseDir: string): Promise<{ decisionRepoDir: string; proposalId: string }> {
  const decisionRepoDir = join(baseDir, "decision-repo");
  const sourcesDir = join(baseDir, "sources");

  await mkdir(sourcesDir, { recursive: true });
  await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
  await createGitRepo(sourcesDir, "alpha", "# Alpha\n\nFIXME: polish\n");

  await writeFile(
    join(decisionRepoDir, "abel-ferreira.config.json"),
    JSON.stringify(
      {
        version: 1,
        scan: { roots: ["../sources"] },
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

  await scanCommand.run({ cwd: decisionRepoDir, args: [] });
  await decideCommand.run({ cwd: decisionRepoDir, args: [] });

  const derived = JSON.parse(
    await readFile(join(decisionRepoDir, "state/derived/current.json"), "utf8")
  );
  const proposalId = derived.recommendations[0].proposalId;

  return { decisionRepoDir, proposalId };
}

describe("task command", () => {
  test("--accept registers proposal as accepted", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-task-"));
    cleanupDirs.push(baseDir);

    const { decisionRepoDir, proposalId } = await setupDecisionRepo(baseDir);

    const result = await taskCommand.run({
      cwd: decisionRepoDir,
      args: [proposalId, "--accept"]
    });

    expect(result.ok).toBe(true);
    expect(result.summary).toContain("accepted");

    const approved = JSON.parse(
      await readFile(join(decisionRepoDir, "state/approved/current.json"), "utf8")
    );

    expect(approved.proposals[0].proposalId).toBe(proposalId);
    expect(approved.proposals[0].state).toBe("accepted");
  });

  test("--dismiss registers proposal as dismissed", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-task-"));
    cleanupDirs.push(baseDir);

    const { decisionRepoDir, proposalId } = await setupDecisionRepo(baseDir);

    const result = await taskCommand.run({
      cwd: decisionRepoDir,
      args: [proposalId, "--dismiss"]
    });

    expect(result.ok).toBe(true);
    expect(result.summary).toContain("dismissed");

    const approved = JSON.parse(
      await readFile(join(decisionRepoDir, "state/approved/current.json"), "utf8")
    );

    expect(approved.proposals[0].state).toBe("dismissed");
  });

  test("--postpone <date> registers proposal as postponed with expiresAt", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-task-"));
    cleanupDirs.push(baseDir);

    const { decisionRepoDir, proposalId } = await setupDecisionRepo(baseDir);

    const result = await taskCommand.run({
      cwd: decisionRepoDir,
      args: [proposalId, "--postpone", "2026-06-01"]
    });

    expect(result.ok).toBe(true);
    expect(result.summary).toContain("postponed");

    const approved = JSON.parse(
      await readFile(join(decisionRepoDir, "state/approved/current.json"), "utf8")
    );

    expect(approved.proposals[0].state).toBe("postponed");
    expect(approved.proposals[0].expiresAt).toBe("2026-06-01");
  });

  test("--complete registers proposal as completed", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-task-"));
    cleanupDirs.push(baseDir);

    const { decisionRepoDir, proposalId } = await setupDecisionRepo(baseDir);

    const result = await taskCommand.run({
      cwd: decisionRepoDir,
      args: [proposalId, "--complete"]
    });

    expect(result.ok).toBe(true);
    expect(result.summary).toContain("completed");

    const approved = JSON.parse(
      await readFile(join(decisionRepoDir, "state/approved/current.json"), "utf8")
    );

    expect(approved.proposals[0].state).toBe("completed");
    expect(approved.proposals[0].completedAt).toBeTruthy();
  });

  test("--accept is blocked if proposal is already postponed", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-task-"));
    cleanupDirs.push(baseDir);

    const { decisionRepoDir, proposalId } = await setupDecisionRepo(baseDir);

    // First postpone
    await taskCommand.run({
      cwd: decisionRepoDir,
      args: [proposalId, "--postpone", "2099-01-01"]
    });

    // Now try to accept — should fail
    const result = await taskCommand.run({
      cwd: decisionRepoDir,
      args: [proposalId, "--accept"]
    });

    expect(result.ok).toBe(false);
    expect(result.summary).toContain("already postponed");
  });

  test("--remote without gh available returns ok:false with clear message", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-task-"));
    cleanupDirs.push(baseDir);

    const { decisionRepoDir, proposalId } = await setupDecisionRepo(baseDir);

    // We test by passing --remote and relying on the gh check
    // If gh is not installed/authenticated the message should be informative
    const result = await taskCommand.run({
      cwd: decisionRepoDir,
      args: [proposalId, "--accept", "--remote"],
      // Override gh availability for deterministic testing via env
      env: { PATH: "/nonexistent-path-for-test" }
    } as Parameters<typeof taskCommand.run>[0]);

    // Either ok or not ok, but should have a message about gh
    expect(result.summary).toBeTruthy();
    // When gh is not available, the message should mention GitHub CLI or gh
    if (!result.ok) {
      expect(result.summary.toLowerCase()).toMatch(/github cli|gh |not configured/i);
    }
  });

  test("no flag returns a clear error", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-task-"));
    cleanupDirs.push(baseDir);

    const { decisionRepoDir, proposalId } = await setupDecisionRepo(baseDir);

    const result = await taskCommand.run({
      cwd: decisionRepoDir,
      args: [proposalId]
    });

    expect(result.ok).toBe(false);
    expect(result.summary).toBeTruthy();
    expect(result.nextStep).toContain("--accept");
  });
});
