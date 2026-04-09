import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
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

describe("decide command", () => {
  test("derives ranked recommendations from observed state", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "machiavelli-decide-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await createGitRepo(sourcesDir, "alpha", "# Alpha\n\nTODO: ship\nFIXME: polish\n");
    await createGitRepo(sourcesDir, "beta", "# Beta\n");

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

    const result = await decideCommand.run({
      cwd: baseDir,
      args: ["decision-repo"]
    });

    expect(result.ok).toBe(true);
    expect(result.summary).toContain("Top focus: alpha");

    const derivedCurrent = JSON.parse(
      await readFile(join(decisionRepoDir, "state/derived/current.json"), "utf8")
    );

    expect(derivedCurrent.recommendationCount).toBe(2);
    expect(derivedCurrent.recommendations[0].repoName).toBe("alpha");
    expect(derivedCurrent.recommendations[0].evidence.items.length).toBeGreaterThan(0);
  });
});
