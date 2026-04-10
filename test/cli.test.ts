import { describe, expect, test } from "bun:test";
import { commands, getCommand } from "../src/commands/index.ts";
import { formatHelp } from "../src/lib/output.ts";

describe("command registry", () => {
  test("exposes the core product loop", () => {
    const names = commands.map((command) => command.name);
    // Core commands
    expect(names).toContain("init");
    expect(names).toContain("scan");
    expect(names).toContain("decide");
    // New commands
    expect(names).toContain("task");
    expect(names).toContain("save");
    expect(names).toContain("publish");
    // Aliases kept for backwards compatibility
    expect(names).toContain("approve");
    expect(names).toContain("build");
  });

  test("looks up known commands", () => {
    expect(getCommand("decide")?.description).toContain("Rank projects");
  });

  test("approve alias resolves to a command", () => {
    expect(getCommand("approve")).toBeDefined();
  });

  test("build alias resolves to a command", () => {
    expect(getCommand("build")).toBeDefined();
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

