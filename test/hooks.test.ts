import { describe, expect, test } from "bun:test";
import { interpolateHookTemplate } from "../src/lib/hooks.ts";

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
