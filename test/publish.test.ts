import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { publishCommand } from "../src/commands/publish.ts";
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

describe("publish command", () => {
  test("without --remote generates site/index.html", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-publish-"));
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

    const result = await publishCommand.run({
      cwd: decisionRepoDir,
      args: []
    });

    expect(result.ok).toBe(true);

    const html = await readFile(join(decisionRepoDir, "site/index.html"), "utf8");
    expect(html).toContain("What should I work on next?");
  });

  test("--remote without gh returns informative message", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-publish-"));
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

    // Build locally first so site/ exists
    await publishCommand.run({ cwd: decisionRepoDir, args: [] });

    // Make gh unavailable by replacing PATH with a directory that has no gh binary
    const originalPath = process.env.PATH;
    process.env.PATH = "/nonexistent";
    let result;
    try {
      result = await publishCommand.run({
        cwd: decisionRepoDir,
        args: ["--remote"]
      });
    } finally {
      process.env.PATH = originalPath;
    }

    // gh is not available — should return an informative failure
    expect(result.ok).toBe(false);
    expect(result.summary.toLowerCase()).toMatch(/github cli|gh |not configured/i);
  });
});
