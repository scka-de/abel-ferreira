import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { CommandDefinition } from "../contracts/types.ts";

const execFileAsync = promisify(execFile);

async function getGitStatus(cwd: string): Promise<string> {
  const { stdout } = await execFileAsync("git", ["-C", cwd, "status", "--porcelain", "state/", "snapshots/"], {
    cwd
  });
  return stdout.trim();
}

export const saveCommand: CommandDefinition = {
  name: "save",
  description: "Commit and push state snapshots to the decision repo remote.",
  async run(context) {
    const cwd = context.cwd;

    try {
      // Check for uncommitted changes in state/ and snapshots/
      const status = await getGitStatus(cwd);

      if (!status) {
        return {
          ok: true,
          summary: "nothing to save",
          nextStep: "Run `abel-ferreira scan && abel-ferreira decide` to generate new state."
        };
      }

      // Stage state/ and snapshots/ — use --ignore-errors so missing dirs don't abort
      await execFileAsync("git", ["-C", cwd, "add", "--ignore-errors", "state/", "snapshots/"]);

      // Commit
      const timestamp = new Date().toISOString();
      await execFileAsync("git", [
        "-C", cwd,
        "commit",
        "-m", `chore: abel-ferreira snapshot ${timestamp}`
      ]);

      // Push
      try {
        await execFileAsync("git", ["-C", cwd, "push"]);
      } catch (pushError) {
        const msg = pushError instanceof Error ? pushError.message : "unknown error";
        const isNoUpstream =
          msg.includes("no upstream") ||
          msg.includes("no such remote") ||
          msg.includes("does not have an upstream") ||
          msg.includes("No configured push destination") ||
          msg.includes("has no upstream branch");
        if (isNoUpstream) {
          return {
            ok: false,
            summary: "Could not push: no remote configured. Run `git remote add origin <url>` first.",
            nextStep: "Add a remote with `git remote add origin <url>` and push manually."
          };
        }
        return {
          ok: false,
          summary: `Snapshot committed but push failed: ${msg}`,
          nextStep: "Check your remote configuration and try again."
        };
      }

      return {
        ok: true,
        summary: `Snapshot committed and pushed at ${timestamp}.`,
        nextStep: "State is now persisted to remote."
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown save error.";
      const isNotGit = message.includes("not a git repository");

      return {
        ok: false,
        summary: isNotGit
          ? "This directory is not a git repository."
          : `Failed to save: ${message}`,
        nextStep: isNotGit
          ? "Run `git init && git remote add origin <url>` first."
          : "Ensure this is a git repository (`git init`) and has a remote configured."
      };
    }
  }
};
