import { describe, expect, test } from "bun:test";
import { commands, getCommand } from "../src/commands/index.ts";
import { formatHelp } from "../src/lib/output.ts";

describe("command registry", () => {
  test("exposes the core product loop", () => {
    expect(commands.map((command) => command.name)).toEqual([
      "init",
      "scan",
      "decide",
      "approve",
      "build"
    ]);
  });

  test("looks up known commands", () => {
    expect(getCommand("decide")?.description).toContain("Rank projects");
  });
});

describe("help output", () => {
  test("includes all commands", () => {
    const help = formatHelp(commands);

    expect(help).toContain("abel-ferreira <command>");
    expect(help).toContain("init");
    expect(help).toContain("scan");
    expect(help).toContain("decide");
    expect(help).toContain("approve");
    expect(help).toContain("build");
  });
});

