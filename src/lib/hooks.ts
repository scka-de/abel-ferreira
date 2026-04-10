import { spawn } from "node:child_process";

export interface HookContext {
  repoName: string;
  repoPath: string;
  title: string;
  proposalClass: string;
  whyNow: string;
}

/** Environment variables injected into every hook process. */
function buildHookEnv(ctx: HookContext): Record<string, string> {
  return {
    ABEL_REPO_NAME: ctx.repoName,
    ABEL_REPO_PATH: ctx.repoPath,
    ABEL_TITLE: ctx.title,
    ABEL_PROPOSAL_CLASS: ctx.proposalClass,
    ABEL_WHY_NOW: ctx.whyNow
  };
}

/**
 * Interpolates `{placeholder}` template variables in a hook command string.
 *
 * WARNING: values are inserted verbatim. Do NOT pass this result to a shell
 * unless every value has been shell-quoted. Prefer using the ABEL_* environment
 * variables that execHook injects instead.
 */
export function interpolateHookTemplate(template: string, ctx: HookContext): string {
  return template
    .replaceAll("{repoName}", ctx.repoName)
    .replaceAll("{repoPath}", ctx.repoPath)
    .replaceAll("{title}", ctx.title)
    .replaceAll("{proposalClass}", ctx.proposalClass)
    .replaceAll("{whyNow}", ctx.whyNow);
}

const HOOK_TIMEOUT_MS = 30_000;

/**
 * Run a shell command as a post-approval hook.
 *
 * Context values are injected as ABEL_* environment variables so the hook
 * can reference them safely without risk of shell injection. Example:
 *
 *   "onApprove": "gh issue create --title \"$ABEL_TITLE\" --repo \"$ABEL_REPO_NAME\""
 *
 * The hook is killed with SIGTERM after 30 seconds.
 * In non-TTY environments, stderr is captured and attached to the thrown error.
 */
export async function execHook(command: string, ctx: HookContext): Promise<void> {
  const isTTY = Boolean(process.stdout.isTTY);
  const hookEnv = buildHookEnv(ctx);

  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, {
      shell: true,
      stdio: isTTY ? "inherit" : ["ignore", "ignore", "pipe"],
      timeout: HOOK_TIMEOUT_MS,
      killSignal: "SIGTERM",
      env: { ...process.env, ...hookEnv }
    });

    const stderrChunks: Buffer[] = [];
    if (!isTTY && child.stderr) {
      child.stderr.on("data", (chunk: Buffer) => stderrChunks.push(chunk));
    }

    child.on("close", (code, signal) => {
      if (signal === "SIGTERM") {
        reject(new Error(`Hook timed out after ${HOOK_TIMEOUT_MS / 1000}s and was killed`));
      } else if (code === 0) {
        resolve();
      } else {
        const stderr = stderrChunks.length > 0 ? `: ${Buffer.concat(stderrChunks).toString().trim()}` : "";
        reject(new Error(`Hook exited with code ${code}${stderr}`));
      }
    });
    child.on("error", reject);
  });
}
