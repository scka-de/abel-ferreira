import { join, resolve } from "node:path";
import type { CommandDefinition } from "../contracts/types.ts";
import { createDecisionRepo } from "../lib/init.ts";

export const initCommand: CommandDefinition = {
  name: "init",
  description: "Create a decision repo scaffold.",
  async run(context) {
    const targetDir = resolve(context.cwd, context.args[0] ?? ".");

    try {
      const createdDir = await createDecisionRepo(targetDir);

      return {
        ok: true,
        summary: `Created abel-ferreira decision repo scaffold at ${createdDir}.`,
        nextStep: `Add repo roots to ${join(createdDir, "abel-ferreira.config.json")} and run \`abel-ferreira scan\`.`
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown init error.";

      return {
        ok: false,
        summary: `Failed to initialize decision repo: ${message}`,
        nextStep: "Use a new directory or an existing empty directory."
      };
    }
  },
};
