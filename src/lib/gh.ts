import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export async function isGhAvailable(): Promise<boolean> {
  try {
    await execFileAsync("gh", ["--version"]);
    return true;
  } catch {
    return false;
  }
}

export async function isGhAuthenticated(): Promise<boolean> {
  try {
    await execFileAsync("gh", ["auth", "status", "--hostname", "github.com"], {
      maxBuffer: 1024 * 64
    });
    return true;
  } catch {
    return false;
  }
}

export function ghNotConfiguredMessage(command: string): string {
  return [
    "GitHub CLI not configured. To " + command + ":",
    "",
    "  1. Install gh:    https://cli.github.com",
    "  2. Authenticate:  gh auth login",
    "  3. Run again:     abel-ferreira " + command + " --remote"
  ].join("\n");
}
