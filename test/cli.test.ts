import { describe, expect, test } from "bun:test";
import { commands, getCommand } from "../src/commands/index.ts";
import { formatHelp } from "../src/lib/output.ts";

describe("command registry", () => {
  test("exposes the core product loop", () => {
    const names = commands.map((command) => command.name);
    expect(names).toContain("init");
    expect(names).toContain("scan");
    expect(names).toContain("decide");
    expect(names).toContain("task");
    expect(names).toContain("status");
    expect(names).toContain("save");
    expect(names).toContain("publish");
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
    expect(help).toContain("task");
    expect(help).toContain("publish");
    expect(help).toContain("status");
    expect(help).not.toContain("\n    approve");
    expect(help).not.toContain("\n    build");
  });
});
