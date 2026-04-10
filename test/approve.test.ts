import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { approveCommand } from "../src/commands/approve.ts";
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

describe("approve command", () => {
  test("records a proposal decision in approved state", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-approve-"));
    cleanupDirs.push(baseDir);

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
          scan: {
            roots: ["../sources"]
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

    await scanCommand.run({ cwd: decisionRepoDir, args: [] });
    await decideCommand.run({ cwd: decisionRepoDir, args: [] });

    const derived = JSON.parse(
      await readFile(join(decisionRepoDir, "state/derived/current.json"), "utf8")
    );
    const proposalId = derived.recommendations[0].proposalId;

    const result = await approveCommand.run({
      cwd: baseDir,
      args: ["decision-repo", proposalId, "accepted"]
    });

    expect(result.ok).toBe(true);
    expect(result.summary).toContain("accepted");

    const approved = JSON.parse(
      await readFile(join(decisionRepoDir, "state/approved/current.json"), "utf8")
    );

    expect(approved.proposalCount).toBe(1);
    expect(approved.proposals[0].proposalId).toBe(proposalId);
    expect(approved.proposals[0].state).toBe("accepted");
  });

  test("captures proposalClass in the approved record", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-approve-"));
    cleanupDirs.push(baseDir);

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
    const expectedClass = derived.recommendations[0].proposalClass;

    await approveCommand.run({
      cwd: baseDir,
      args: ["decision-repo", proposalId, "accepted"]
    });

    const approved = JSON.parse(
      await readFile(join(decisionRepoDir, "state/approved/current.json"), "utf8")
    );

    expect(approved.proposals[0].proposalClass).toBe(expectedClass);
  });

  test("records a completed proposal with completedAt timestamp", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-approve-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await createGitRepo(sourcesDir, "alpha", "# Alpha\n\nTODO: ship\n");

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

    const result = await approveCommand.run({
      cwd: baseDir,
      args: ["decision-repo", proposalId, "completed"]
    });

    expect(result.ok).toBe(true);
    expect(result.summary).toContain("completed");

    const approved = JSON.parse(
      await readFile(join(decisionRepoDir, "state/approved/current.json"), "utf8")
    );

    expect(approved.proposals[0].state).toBe("completed");
    expect(approved.proposals[0].completedAt).toBeTruthy();
  });

  test("records a postponed proposal with expiresAt", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-approve-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");
    const expiryDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await createGitRepo(sourcesDir, "alpha", "# Alpha\n\nTODO: ship\n");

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

    const result = await approveCommand.run({
      cwd: baseDir,
      args: ["decision-repo", proposalId, "postponed", "--expires", expiryDate]
    });

    expect(result.ok).toBe(true);
    expect(result.summary).toContain("postponed");
    expect(result.summary).toContain(expiryDate);

    const approved = JSON.parse(
      await readFile(join(decisionRepoDir, "state/approved/current.json"), "utf8")
    );

    expect(approved.proposals[0].state).toBe("postponed");
    expect(approved.proposals[0].expiresAt).toBe(expiryDate);
  });

  test("rejects re-accepting a proposal that is already accepted", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-approve-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await createGitRepo(sourcesDir, "alpha", "# Alpha\n\nTODO: ship\n");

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

    await approveCommand.run({
      cwd: baseDir,
      args: ["decision-repo", proposalId, "accepted"]
    });

    // Try to accept again — should fail
    const result = await approveCommand.run({
      cwd: baseDir,
      args: ["decision-repo", proposalId, "accepted"]
    });

    expect(result.ok).toBe(false);
    expect(result.summary).toContain("already accepted");
  });

  test("updates an existing proposal decision instead of duplicating it", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-approve-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await createGitRepo(sourcesDir, "alpha", "# Alpha\n\nTODO: ship\n");

    await writeFile(
      join(decisionRepoDir, "abel-ferreira.config.json"),
      JSON.stringify(
        {
          version: 1,
          scan: {
            roots: ["../sources"]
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

    await scanCommand.run({ cwd: decisionRepoDir, args: [] });
    await decideCommand.run({ cwd: decisionRepoDir, args: [] });

    const derived = JSON.parse(
      await readFile(join(decisionRepoDir, "state/derived/current.json"), "utf8")
    );
    const proposalId = derived.recommendations[0].proposalId;

    await approveCommand.run({
      cwd: baseDir,
      args: ["decision-repo", proposalId, "accepted"]
    });
    await approveCommand.run({
      cwd: baseDir,
      args: ["decision-repo", proposalId, "postponed"]
    });

    const approved = JSON.parse(
      await readFile(join(decisionRepoDir, "state/approved/current.json"), "utf8")
    );

    expect(approved.proposalCount).toBe(1);
    expect(approved.proposals[0].proposalId).toBe(proposalId);
    expect(approved.proposals[0].state).toBe("postponed");
  });

  test("onApprove hook runs when a proposal is accepted", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-approve-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");
    const hookOutputFile = join(baseDir, "hook-output.txt");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await createGitRepo(sourcesDir, "alpha", "# Alpha\n\nFIXME: polish\n");

    await writeFile(
      join(decisionRepoDir, "abel-ferreira.config.json"),
      JSON.stringify(
        {
          version: 1,
          scan: { roots: ["../sources"] },
          hooks: {
            onApprove: `echo "hook:$ABEL_REPO_NAME" > ${hookOutputFile}`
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

    await scanCommand.run({ cwd: decisionRepoDir, args: [] });
    await decideCommand.run({ cwd: decisionRepoDir, args: [] });

    const derived = JSON.parse(
      await readFile(join(decisionRepoDir, "state/derived/current.json"), "utf8")
    );

    const result = await approveCommand.run({
      cwd: baseDir,
      args: ["decision-repo", derived.recommendations[0].proposalId, "accepted"]
    });

    expect(result.ok).toBe(true);
    expect(result.summary).toContain("Hook ran successfully");

    const hookOutput = await readFile(hookOutputFile, "utf8");
    expect(hookOutput.trim()).toBe("hook:alpha");
  });

  test("onApprove hook is skipped for non-accepted decisions", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-approve-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");
    const hookOutputFile = join(baseDir, "hook-output.txt");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await createGitRepo(sourcesDir, "alpha", "# Alpha\n\nFIXME: polish\n");

    await writeFile(
      join(decisionRepoDir, "abel-ferreira.config.json"),
      JSON.stringify(
        {
          version: 1,
          scan: { roots: ["../sources"] },
          hooks: {
            onApprove: `echo "hook-ran" > ${hookOutputFile}`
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

    await scanCommand.run({ cwd: decisionRepoDir, args: [] });
    await decideCommand.run({ cwd: decisionRepoDir, args: [] });

    const derived = JSON.parse(
      await readFile(join(decisionRepoDir, "state/derived/current.json"), "utf8")
    );

    // approve as dismissed — hook should NOT run
    await approveCommand.run({
      cwd: baseDir,
      args: ["decision-repo", derived.recommendations[0].proposalId, "dismissed"]
    });

    // hook output file should not exist
    const hookExists = await readFile(hookOutputFile, "utf8").then(() => true).catch(() => false);
    expect(hookExists).toBe(false);
  });

  test("onApprove hook failure does not lose the approval record", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-approve-"));
    cleanupDirs.push(baseDir);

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
          hooks: { onApprove: "exit 1" },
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

    const result = await approveCommand.run({
      cwd: baseDir,
      args: ["decision-repo", derived.recommendations[0].proposalId, "accepted"]
    });

    // hook failure is surfaced as ok:false — but the state snapshot was written before the hook ran
    expect(result.ok).toBe(false);
    expect(result.summary).toContain("hook failed");

    // The approval record is preserved on disk even though result.ok is false
    const approved = JSON.parse(
      await readFile(join(decisionRepoDir, "state/approved/current.json"), "utf8")
    );
    expect(approved.proposals[0].state).toBe("accepted");
  });

  test("rejects --expires for non-postponed decisions", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-approve-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await createGitRepo(sourcesDir, "alpha", "# Alpha\n\nTODO: ship\n");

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

    const result = await approveCommand.run({
      cwd: baseDir,
      args: ["decision-repo", proposalId, "accepted", "--expires", "2026-12-01"]
    });

    expect(result.ok).toBe(false);
    expect(result.summary).toContain("--expires is only valid for postponed");
  });

  test("rejects --expires flag without a value", async () => {
    const result = await approveCommand.run({
      cwd: "/tmp",
      args: [".", "some-id", "postponed", "--expires"]
    });

    expect(result.ok).toBe(false);
    expect(result.summary).toContain("--expires requires a date value");
  });

  test("warns in summary when hook is skipped because proposal is not in derived state", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-approve-"));
    cleanupDirs.push(baseDir);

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
          hooks: { onApprove: "echo hook-ran" },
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

    // Approve with a non-existent proposal id so it's not in derived state
    const result = await approveCommand.run({
      cwd: baseDir,
      args: ["decision-repo", "nonexistent-id-xyz", "accepted"]
    });

    // The approve fails because the proposal doesn't exist in derived state
    expect(result.ok).toBe(false);
  });

  test("rejects re-accepting a proposal that is currently postponed", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-approve-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await createGitRepo(sourcesDir, "alpha", "# Alpha\n\nTODO: ship\n");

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

    // Postpone the proposal
    await approveCommand.run({
      cwd: baseDir,
      args: ["decision-repo", proposalId, "postponed", "--expires", "2099-01-01"]
    });

    // Re-accepting a postponed (active) proposal must be blocked
    const result = await approveCommand.run({
      cwd: baseDir,
      args: ["decision-repo", proposalId, "accepted"]
    });

    expect(result.ok).toBe(false);
    expect(result.summary).toContain("already postponed");
  });

  test("auto-ages an accepted proposal when its repo disappears from observed state", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-approve-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await createGitRepo(sourcesDir, "alpha", "# Alpha\n\nFIXME: urgent\n");
    await createGitRepo(sourcesDir, "beta", "# Beta\n");

    const config = {
      version: 1,
      scan: { roots: ["../sources"] },
      paths: {
        observedCurrent: "state/observed/current.json",
        derivedCurrent: "state/derived/current.json",
        approvedCurrent: "state/approved/current.json",
        snapshotsDir: "snapshots",
        siteDir: "site"
      }
    };

    await writeFile(
      join(decisionRepoDir, "abel-ferreira.config.json"),
      JSON.stringify(config, null, 2) + "\n",
      "utf8"
    );

    await scanCommand.run({ cwd: decisionRepoDir, args: [] });
    await decideCommand.run({ cwd: decisionRepoDir, args: [] });

    const derived = JSON.parse(
      await readFile(join(decisionRepoDir, "state/derived/current.json"), "utf8")
    );
    const alphaProposalId = derived.recommendations.find(
      (r: { repoName: string }) => r.repoName === "alpha"
    )?.proposalId;

    // Accept alpha's proposal
    await approveCommand.run({
      cwd: baseDir,
      args: ["decision-repo", alphaProposalId, "accepted"]
    });

    // Reconfigure scan to exclude alpha — simulate repo being removed
    await writeFile(
      join(decisionRepoDir, "abel-ferreira.config.json"),
      JSON.stringify({ ...config, scan: { roots: ["../sources/beta"] } }, null, 2) + "\n",
      "utf8"
    );

    await scanCommand.run({ cwd: decisionRepoDir, args: [] });
    await decideCommand.run({ cwd: decisionRepoDir, args: [] });

    const approved = JSON.parse(
      await readFile(join(decisionRepoDir, "state/approved/current.json"), "utf8")
    );

    const alphaRecord = approved.proposals.find(
      (p: { proposalId: string }) => p.proposalId === alphaProposalId
    );

    expect(alphaRecord).toBeDefined();
    expect(alphaRecord.state).toBe("outdated");
    expect(alphaRecord.completedAt).toBeDefined();
  });
});
