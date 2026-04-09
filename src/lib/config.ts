import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { DecisionRepoConfig } from "../contracts/types.ts";

export async function readDecisionRepoConfig(cwd: string): Promise<DecisionRepoConfig> {
  const raw = await readFile(join(cwd, "machiavelli.config.json"), "utf8");
  return JSON.parse(raw) as DecisionRepoConfig;
}

export async function hasDecisionRepoConfig(cwd: string): Promise<boolean> {
  try {
    await stat(join(cwd, "machiavelli.config.json"));
    return true;
  } catch {
    return false;
  }
}
