import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execHook, interpolateHookTemplate } from "../src/lib/hooks.ts";

describe("interpolateHookTemplate", () => {
  test("substitutes all template variables", () => {
    const template =
      "echo '{repoName} {repoPath} {title} {proposalClass} {whyNow}'";
    const result = interpolateHookTemplate(template, {
      repoName: "my-repo",
      repoPath: "/home/user/projects/my-repo",
      title: "Ship v2",
      proposalClass: "focus-todo",
      whyNow: "deadline is close. strategic value is high"
    });
    expect(result).toBe(
      "echo 'my-repo /home/user/projects/my-repo Ship v2 focus-todo deadline is close. strategic value is high'"
    );
  });

  test("replaces all occurrences of the same variable", () => {
    const result = interpolateHookTemplate("cd {repoPath} && ls {repoPath}", {
      repoName: "r",
      repoPath: "/tmp/r",
      title: "t",
      proposalClass: "p",
      whyNow: "w"
    });
    expect(result).toBe("cd /tmp/r && ls /tmp/r");
  });

  test("leaves unrecognized placeholders untouched", () => {
    const result = interpolateHookTemplate("echo {unknown}", {
      repoName: "r",
      repoPath: "/p",
      title: "t",
      proposalClass: "c",
      whyNow: "w"
    });
    expect(result).toBe("echo {unknown}");
  });

  test("handles empty whyNow gracefully", () => {
    const result = interpolateHookTemplate("note: {whyNow}", {
      repoName: "r",
      repoPath: "/p",
      title: "t",
      proposalClass: "c",
      whyNow: ""
    });
    expect(result).toBe("note: ");
  });
});

const CTX = {
  repoName: "my-repo",
  repoPath: "/projects/my-repo",
  title: "Ship v2",
  proposalClass: "focus-fixme",
  whyNow: "deadline is close"
};

describe("execHook", () => {
  test("resolves when command exits with code 0", async () => {
    await expect(execHook("exit 0", CTX)).resolves.toBeUndefined();
  });

  test("rejects with exit code when command fails", async () => {
    await expect(execHook("exit 3", CTX)).rejects.toThrow("Hook exited with code 3");
  });

  test("includes stderr in error message on failure", async () => {
    await expect(
      execHook("echo 'something went wrong' >&2; exit 1", CTX)
    ).rejects.toThrow("something went wrong");
  });

  test("rejects with code 127 when command is not found", async () => {
    await expect(execHook("__nonexistent_command_xyz__", CTX)).rejects.toThrow(
      "Hook exited with code 127"
    );
  });

  test("injects all five ABEL_* env vars into the child process", async () => {
    const outFile = join(await mkdtemp(join(tmpdir(), "abel-ferreira-hooks-")), "out.txt");

    await execHook(
      `printf '%s\\n' "$ABEL_REPO_NAME" "$ABEL_REPO_PATH" "$ABEL_TITLE" "$ABEL_PROPOSAL_CLASS" "$ABEL_WHY_NOW" > ${outFile}`,
      CTX
    );

    const lines = (await readFile(outFile, "utf8")).trim().split("\n");
    await rm(outFile, { force: true });

    expect(lines[0]).toBe(CTX.repoName);
    expect(lines[1]).toBe(CTX.repoPath);
    expect(lines[2]).toBe(CTX.title);
    expect(lines[3]).toBe(CTX.proposalClass);
    expect(lines[4]).toBe(CTX.whyNow);
  });
});
