import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { approveCommand } from "../src/commands/approve.ts";
import { buildCommand } from "../src/commands/build.ts";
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

async function createBranch(repoDir: string, branchName: string): Promise<void> {
  await execFileAsync("git", ["-C", repoDir, "branch", branchName]);
}

async function commitAll(repoDir: string, message: string): Promise<void> {
  await execFileAsync("git", ["-C", repoDir, "add", "."]);
  await execFileAsync("git", ["-C", repoDir, "commit", "-m", message]);
}

describe("build command", () => {
  test("generates a static dashboard from current state", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-build-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    const alpha = await createGitRepo(sourcesDir, "alpha", "# Alpha\n\nFIXME: polish\n");
    await createGitRepo(sourcesDir, "beta", "# Beta\n\nTODO: ship\n");
    await writeFile(join(alpha, "package.json"), '{ "name": "alpha" }\n', "utf8");
    await createBranch(alpha, "experiment-a");
    await createBranch(alpha, "experiment-b");
    await createBranch(alpha, "experiment-c");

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
    expect(derived.topFocusContext.repoName).toBe("alpha");
    await approveCommand.run({
      cwd: decisionRepoDir,
      args: [decisionRepoDir, derived.recommendations[0].proposalId, "accepted"]
    });

    const result = await buildCommand.run({
      cwd: baseDir,
      args: ["decision-repo"]
    });

    expect(result.ok).toBe(true);

    const html = await readFile(join(decisionRepoDir, "site/index.html"), "utf8");

    expect(html).toContain("What should I work on next?");
    expect(html).toContain("alpha");
    expect(html).toContain("accepted");
    expect(html).toContain("Proposal lifecycle");
    expect(html).toContain("Proposal class:");
    expect(html).toContain("Wins:");
    expect(html).toContain("beats on");
    expect(html).toContain("focus-now");
    expect(html).toContain("Why now:");
    expect(html).toContain("Why not the next options:");
    expect(html).toContain("Observed portfolio state");
    expect(html).toContain("high drift");
    expect(html).toContain("project_type");
    expect(html).toContain("Working tree");
    expect(html).toContain("Decision timeline");
    expect(html).toContain("Delta");
  });

  test("build works before any approval is recorded", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-build-"));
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

    const result = await buildCommand.run({
      cwd: baseDir,
      args: ["decision-repo"]
    });

    expect(result.ok).toBe(true);

    const html = await readFile(join(decisionRepoDir, "site/index.html"), "utf8");
    expect(html).toContain("suggested");
    expect(html).toContain("focus-now");
    expect(html).toContain("Proposal class:");
    expect(html).toContain("Wins:");
    expect(html).toContain("Why now:");
    expect(html).toContain("No approved decisions recorded yet.");
  });

  test("renders the empty portfolio table correctly when no repos are configured", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-build-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");

    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await writeFile(
      join(decisionRepoDir, "abel-ferreira.config.json"),
      JSON.stringify(
        {
          version: 1,
          scan: {
            roots: []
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
    await buildCommand.run({ cwd: decisionRepoDir, args: [] });

    const html = await readFile(join(decisionRepoDir, "site/index.html"), "utf8");
    expect(html).toContain('colspan="11"');
    expect(html).toContain("No repos scanned yet.");
  });

  test("renders historical timeline entries from snapshots", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-build-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    const alpha = await createGitRepo(sourcesDir, "alpha", "# Alpha\n\nTODO: ship\n");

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

    await writeFile(join(alpha, "TODO.md"), "TODO: tighten the release loop\n", "utf8");
    await commitAll(alpha, "Add tracked todo");

    await scanCommand.run({ cwd: decisionRepoDir, args: [] });
    await decideCommand.run({ cwd: decisionRepoDir, args: [] });
    await buildCommand.run({ cwd: decisionRepoDir, args: [] });

    const html = await readFile(join(decisionRepoDir, "site/index.html"), "utf8");
    const timelineMatches = html.match(/<tr>\s*<td>.*?<\/td>\s*<td>alpha<\/td>/g) ?? [];

    expect(html).toContain("Decision timeline");
    expect(timelineMatches.length).toBeGreaterThan(1);
    expect(html).toContain("latest recorded state");
    expect(html).toContain("no material change captured");
  });

  test("renders proposal lifecycle section with open bucket for accepted proposals", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-build-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await createGitRepo(sourcesDir, "alpha", "# Alpha\n\nFIXME: ship\n");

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

    await approveCommand.run({
      cwd: decisionRepoDir,
      args: [decisionRepoDir, derived.recommendations[0].proposalId, "accepted"]
    });

    await buildCommand.run({ cwd: decisionRepoDir, args: [] });
    const html = await readFile(join(decisionRepoDir, "site/index.html"), "utf8");

    expect(html).toContain("Proposal lifecycle");
    expect(html).toContain("Open (1)");
    expect(html).toContain("state-accepted");
    expect(html).toContain("Working on now");
  });

  test("renders suppression badge on cards when proposal is open", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-build-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await createGitRepo(sourcesDir, "alpha", "# Alpha\n\nFIXME: ship\n");
    await createGitRepo(sourcesDir, "beta", "# Beta\n");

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
    await approveCommand.run({
      cwd: decisionRepoDir,
      args: [decisionRepoDir, derived.recommendations[0].proposalId, "accepted"]
    });

    // Re-decide so suppression is baked into derived state
    await decideCommand.run({ cwd: decisionRepoDir, args: [] });
    await buildCommand.run({ cwd: decisionRepoDir, args: [] });

    const html = await readFile(join(decisionRepoDir, "site/index.html"), "utf8");

    expect(html).toContain("badge-suppressed");
    expect(html).toContain("open proposal");
    expect(html).toContain("card-suppressed");
  });

  test("renders confidence level badges on recommendation cards", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-build-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await createGitRepo(sourcesDir, "alpha", "# Alpha\n\nFIXME: ship\n");

    await writeFile(
      join(decisionRepoDir, "abel-ferreira.config.json"),
      JSON.stringify(
        {
          version: 1,
          scan: { roots: ["../sources"] },
          decision: { repos: { alpha: { strategicValue: 5, nextTaskKnown: true } } },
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
    await buildCommand.run({ cwd: decisionRepoDir, args: [] });

    const html = await readFile(join(decisionRepoDir, "site/index.html"), "utf8");

    expect(html).toContain("badge-confidence");
    expect(html).toContain("confidence");
  });

  test("renders timeline deltas when focus or counts change", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "abel-ferreira-build-"));
    cleanupDirs.push(baseDir);

    const decisionRepoDir = join(baseDir, "decision-repo");
    const sourcesDir = join(baseDir, "sources");

    await mkdir(sourcesDir, { recursive: true });
    await initCommand.run({ cwd: baseDir, args: ["decision-repo"] });
    await createGitRepo(sourcesDir, "alpha", "# Alpha\n");
    await createGitRepo(sourcesDir, "beta", "# Beta\n\nTODO: ship\n");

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
    await approveCommand.run({
      cwd: decisionRepoDir,
      args: [decisionRepoDir, derived.recommendations[0].proposalId, "accepted"]
    });

    await mkdir(join(sourcesDir, "alpha", ".github", "workflows"), { recursive: true });
    await writeFile(
      join(sourcesDir, "alpha", "README.md"),
      [
        "# Alpha",
        "",
        "Operational path for the current release.",
        "",
        "Status: active",
        "",
        "## Runbook",
        "",
        "Ship the next cut."
      ].join("\n"),
      "utf8"
    );
    await writeFile(join(sourcesDir, "alpha", "TODO.md"), "TODO: overtake beta\n", "utf8");
    await writeFile(
      join(sourcesDir, "alpha", "package.json"),
      JSON.stringify(
        {
          name: "alpha",
          version: "0.1.0",
          dependencies: {
            zod: "^3.0.0",
            hono: "^4.0.0"
          }
        },
        null,
        2
      ) + "\n",
      "utf8"
    );
    await writeFile(
      join(sourcesDir, "alpha", "CLAUDE.md"),
      ["Status: active", "Tech stack: Bun, TypeScript", "", "Current release push."].join("\n"),
      "utf8"
    );
    await writeFile(join(sourcesDir, "alpha", ".github/workflows/ci.yml"), "name: ci\n", "utf8");
    await writeFile(join(sourcesDir, "alpha", ".github/workflows/release.yml"), "name: release\n", "utf8");
    await commitAll(join(sourcesDir, "alpha"), "Add alpha release path");

    await scanCommand.run({ cwd: decisionRepoDir, args: [] });
    await decideCommand.run({ cwd: decisionRepoDir, args: [] });
    await buildCommand.run({ cwd: decisionRepoDir, args: [] });

    const html = await readFile(join(decisionRepoDir, "site/index.html"), "utf8");
    expect(html).toContain("top focus changed to");
    expect(html).toContain("approved +1");
  });
});
