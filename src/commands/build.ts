import { relative, resolve } from "node:path";
import type { CommandDefinition } from "../contracts/types.ts";
import { readDashboardData, renderDashboardHtml, writeDashboard } from "../lib/build.ts";
import { hasDecisionRepoConfig, readDecisionRepoConfig } from "../lib/config.ts";

export const buildCommand: CommandDefinition = {
  name: "build",
  description: "Generate the static dashboard output.",
  async run(context) {
    const requestedDir = context.args[0] ? resolve(context.cwd, context.args[0]) : context.cwd;

    try {
      const decisionRepoDir = (await hasDecisionRepoConfig(requestedDir)) ? requestedDir : context.cwd;
      const config = await readDecisionRepoConfig(decisionRepoDir);
      const data = await readDashboardData(decisionRepoDir, config);
      const html = renderDashboardHtml(data);
      const outputPath = await writeDashboard(decisionRepoDir, config, html);

      return {
        ok: true,
        summary: `Generated dashboard at ${relative(decisionRepoDir, outputPath)}.`,
        nextStep: "Open the generated HTML file or publish the site directory."
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown build error.";

      return {
        ok: false,
        summary: `Failed to build dashboard: ${message}`,
        nextStep: `Verify ${(relative(process.cwd(), requestedDir) || ".")}/state contains current observed, derived, and approved state files.`
      };
    }
  }
};

