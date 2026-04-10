import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { DecisionRepoConfig } from "../contracts/types.ts";

function normalizeConfig(parsed: Partial<DecisionRepoConfig>): DecisionRepoConfig {
  return {
    version: 1,
    scan: {
      roots: parsed.scan?.roots ?? []
    },
    decision: {
      repos: parsed.decision?.repos ?? {}
    },
    hooks: parsed.hooks,
    paths: {
      observedCurrent: parsed.paths?.observedCurrent ?? "state/observed/current.json",
      derivedCurrent: parsed.paths?.derivedCurrent ?? "state/derived/current.json",
      approvedCurrent: parsed.paths?.approvedCurrent ?? "state/approved/current.json",
      snapshotsDir: parsed.paths?.snapshotsDir ?? "snapshots",
      siteDir: parsed.paths?.siteDir ?? "site"
    }
  };
}

export async function readDecisionRepoConfig(cwd: string): Promise<DecisionRepoConfig> {
  const raw = await readFile(join(cwd, "abel-ferreira.config.json"), "utf8");
  return normalizeConfig(JSON.parse(raw) as Partial<DecisionRepoConfig>);
}

export async function hasDecisionRepoConfig(cwd: string): Promise<boolean> {
  try {
    await stat(join(cwd, "abel-ferreira.config.json"));
    return true;
  } catch {
    return false;
  }
}
