import { execFile } from "node:child_process";
import { relative, resolve } from "node:path";
import { promisify } from "node:util";
import type { CommandDefinition } from "../contracts/types.ts";
import { hasDecisionRepoConfig, readDecisionRepoConfig } from "../lib/config.ts";
import { readDashboardData, renderDashboardHtml, writeDashboard } from "../lib/build.ts";
import { isGhAvailable, isGhAuthenticated, ghNotConfiguredMessage } from "../lib/gh.ts";

const execFileAsync = promisify(execFile);

export const publishCommand: CommandDefinition = {
  name: "publish",
  description: "Generate the static dashboard and optionally deploy to GitHub Pages.",
  async run(context) {
    const hasRemote = context.args.includes("--remote");
    // Remove --remote from args before resolving dir
    const filteredArgs = context.args.filter((a) => a !== "--remote");
    const requestedDir = filteredArgs[0] ? resolve(context.cwd, filteredArgs[0]) : context.cwd;

    try {
      const decisionRepoDir = (await hasDecisionRepoConfig(requestedDir)) ? requestedDir : context.cwd;
      const config = await readDecisionRepoConfig(decisionRepoDir);
      const data = await readDashboardData(decisionRepoDir, config);
      const html = renderDashboardHtml(data);
      const outputPath = await writeDashboard(decisionRepoDir, config, html);

      const localSummary = `Generated dashboard at ${relative(decisionRepoDir, outputPath)}.`;

      if (!hasRemote) {
        return {
          ok: true,
          summary: localSummary,
          nextStep: "Open the generated HTML file or run with --remote to deploy to GitHub Pages."
        };
      }

      // --remote: check gh availability
      const ghAvailable = await isGhAvailable();
      const ghAuthed = ghAvailable ? await isGhAuthenticated() : false;

      if (!ghAvailable || !ghAuthed) {
        return {
          ok: false,
          summary: ghNotConfiguredMessage("deploy to GitHub Pages"),
          nextStep: "Install and authenticate gh, then re-run with --remote."
        };
      }

      // Deploy to GitHub Pages
      try {
        await execFileAsync("gh", ["pages", "deploy", config.paths.siteDir, "--no-prompt"], {
          cwd: decisionRepoDir
        });
      } catch (deployError) {
        const msg = deployError instanceof Error ? deployError.message : "unknown error";
        return {
          ok: false,
          summary: `${localSummary} GitHub Pages deploy failed: ${msg}`,
          nextStep: "Check that this repo has GitHub Pages configured and you have push access."
        };
      }

      return {
        ok: true,
        summary: `${localSummary} Deployed to GitHub Pages.`,
        nextStep: "Your dashboard is live on GitHub Pages."
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown publish error.";

      return {
        ok: false,
        summary: `Failed to publish dashboard: ${message}`,
        nextStep: `Verify state contains current observed, derived, and approved state files.`
      };
    }
  }
};
