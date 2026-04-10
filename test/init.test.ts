import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initCommand } from "../src/commands/init.ts";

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
});
