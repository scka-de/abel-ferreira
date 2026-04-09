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
  await execFileAsync("git", ["-C", repoDir, "config", "user.name", "Machiavelli Test"]);
  await execFileAsync("git", ["-C", repoDir, "config", "user.email", "test@example.com"]);
  await writeFile(join(repoDir, "README.md"), readmeContent, "utf8");
  await execFileAsync("git", ["-C", repoDir, "add", "README.md"]);
  await execFileAsync("git", ["-C", repoDir, "commit", "-m", "Initial commit"]);

  return repoDir;
}

describe("approve command", () => {
  test("records a proposal decision in approved state", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "machiavelli-approve-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await createGitRepo(sourcesDir, "alpha", "# Alpha\n\nFIXME: polish\n");

    await writeFile(
      join(decisionRepoDir, "machiavelli.config.json"),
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

  test("updates an existing proposal decision instead of duplicating it", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "machiavelli-approve-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await createGitRepo(sourcesDir, "alpha", "# Alpha\n\nTODO: ship\n");

    await writeFile(
      join(decisionRepoDir, "machiavelli.config.json"),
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
});
