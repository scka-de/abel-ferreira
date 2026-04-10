import { execFile } from "node:child_process";
import { relative, resolve } from "node:path";
import { promisify } from "node:util";
import type { CommandDefinition } from "../contracts/types.ts";
import { hasDecisionRepoConfig, readDecisionRepoConfig } from "../lib/config.ts";
import { readDashboardData, renderDashboardHtml, writeDashboard } from "../lib/build.ts";
import { isGhAvailable, isGhAuthenticated, ghNotConfiguredMessage } from "../lib/gh.ts";

const execFileAsync = promisify(execFile);

/**
 * Push the contents of siteDir as a commit to the remote gh-pages branch.
 * Uses `git commit-tree` to create an orphan-style commit from the subtree
 * and force-pushes it to origin/gh-pages — no external tools required.
 */
async function deployToGhPages(repoDir: string, siteDir: string): Promise<void> {
  // Resolve the tree object for HEAD:<siteDir>
  const { stdout: treeRef } = await execFileAsync("git", [
    "-C", repoDir,
    "rev-parse", `HEAD:${siteDir}`
  ]);
  const treeHash = treeRef.trim();

  // Create a standalone commit from that tree
  const { stdout: commitRef } = await execFileAsync("git", [
    "-C", repoDir,
    "-c", "commit.gpgsign=false",
    "commit-tree",
    treeHash,
    "-m", "chore: deploy gh-pages"
  ]);
  const commitHash = commitRef.trim();

  // Force-push the new commit to gh-pages
  await execFileAsync("git", [
    "-C", repoDir,
    "push", "origin", `${commitHash}:refs/heads/gh-pages`, "--force"
  ]);
}

export const publishCommand: CommandDefinition = {
  name: "publish",
  description: "Generate the static dashboard and optionally deploy to GitHub Pages.",
  async run(context) {
    const hasRemote = context.args.includes("--remote");
    // Remove --remote from args before resolving dir
    const filteredArgs = context.args.filter((a) => a !== "--remote");
    const requestedDir = filteredArgs[0] ? resolve(context.cwd, filteredArgs[0]) : context.cwd;

    // Fix 10: if an explicit directory was provided but has no config, return a clear error
    if (filteredArgs[0] && !(await hasDecisionRepoConfig(requestedDir))) {
      return {
        ok: false,
        summary: `The directory '${filteredArgs[0]}' is not a decision repo (no abel-ferreira.config.json found).`,
        nextStep: "Run `abel-ferreira init <dir>` to initialise a decision repo, or omit the path to use the current directory."
      };
    }

    try {
      const decisionRepoDir = requestedDir;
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

      // --remote: check gh availability (only needed for authentication guard)
      const ghAvailable = await isGhAvailable();
      const ghAuthed = ghAvailable ? await isGhAuthenticated() : false;

      if (!ghAvailable || !ghAuthed) {
        return {
          ok: false,
          summary: ghNotConfiguredMessage("deploy to GitHub Pages"),
          nextStep: "Install and authenticate gh, then re-run with --remote."
        };
      }

      // Deploy to GitHub Pages via git push to gh-pages branch
      try {
        await deployToGhPages(decisionRepoDir, config.paths.siteDir);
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
      const isNoConfig = message.includes("abel-ferreira.config.json") || message.includes("ENOENT");

      return {
        ok: false,
        summary: isNoConfig
          ? "No decision repo found in the current directory."
          : `Failed to publish dashboard: ${message}`,
        nextStep: isNoConfig
          ? "Run `abel-ferreira init` to create a decision repo here, or navigate to your decision repo first."
          : "Verify state contains current observed, derived, and approved state files."
      };
    }
  }
};
