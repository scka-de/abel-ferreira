import type {
  ApprovedProposalRecord,
  ApprovedStateSnapshot,
  ObservedStateSnapshot,
  ProposalState,
  SuppressedProposalEntry
} from "../contracts/types.ts";

export function isTerminalState(state: ProposalState): boolean {
  return state === "completed" || state === "dismissed" || state === "outdated" || state === "refined";
}

export function isActiveState(state: ProposalState): boolean {
  return state === "accepted" || state === "postponed";
}

/**
 * Returns a map of `${repoId}:${proposalClass}` -> record for all proposals
 * that are currently "open" (accepted, or postponed and not yet expired).
 */
export function computeActiveSuppressions(
  approved: ApprovedStateSnapshot,
  now: Date
): Map<string, ApprovedProposalRecord> {
  const result = new Map<string, ApprovedProposalRecord>();

  for (const record of approved.proposals) {
    if (!isActiveState(record.state)) {
      continue;
    }

    if (record.state === "postponed" && record.expiresAt) {
      const expiry = new Date(record.expiresAt).getTime();
      if (Number.isNaN(expiry)) {
        process.stderr.write(
          `[abel-ferreira] Warning: proposal ${record.proposalId} has an invalid expiresAt value "${record.expiresAt}" — it will suppress indefinitely until corrected.\n`
        );
      } else if (expiry <= now.getTime()) {
        continue;
      }
    }

    const key = `${record.repoId}:${record.proposalClass}`;
    result.set(key, record);
  }

  return result;
}

/**
 * Builds the list of suppressed proposal entries for the derived state,
 * derived from the active suppression map.
 */
export function buildSuppressedEntries(
  suppressions: Map<string, ApprovedProposalRecord>
): SuppressedProposalEntry[] {
  return Array.from(suppressions.values()).map((record) => ({
    proposalId: record.proposalId,
    repoId: record.repoId,
    proposalClass: record.proposalClass,
    reason: record.state as "accepted" | "postponed",
    suppressedUntil: record.expiresAt
  }));
}

/**
 * Auto-ages proposals whose conditions have changed:
 * - accepted/postponed proposals for repos that no longer appear in observed state
 * - postponed proposals whose expiresAt has passed (they should re-surface, not stay suppressed)
 *
 * Returns a new ApprovedStateSnapshot with auto-aged records marked as "outdated".
 */
export function autoAgeProposals(
  approved: ApprovedStateSnapshot,
  observed: ObservedStateSnapshot,
  now: Date
): { snapshot: ApprovedStateSnapshot; agedCount: number } {
  const observedRepoIds = new Set(observed.repos.map((repo) => repo.id));
  let agedCount = 0;

  const proposals = approved.proposals.map((record) => {
    if (isTerminalState(record.state)) {
      return record;
    }

    // Repo no longer in observed state — auto-age active proposals
    if ((record.state === "accepted" || record.state === "postponed") && !observedRepoIds.has(record.repoId)) {
      agedCount += 1;
      return {
        ...record,
        state: "outdated" as ProposalState,
        completedAt: now.toISOString()
      };
    }

    return record;
  });

  if (agedCount === 0) {
    return { snapshot: approved, agedCount: 0 };
  }

  const generatedAt = now.toISOString();
  return {
    snapshot: {
      version: 1,
      generatedAt,
      proposalCount: proposals.length,
      proposals
    },
    agedCount
  };
}

/**
 * Backfills missing proposalClass on old records (pre-schema records won't have it).
 * Uses the proposalId as a fallback key so identity is preserved.
 */
export function normalizeProposalRecord(record: Partial<ApprovedProposalRecord>): ApprovedProposalRecord {
  if (!record.proposalId) {
    process.stderr.write(
      `[abel-ferreira] Warning: approved state contains a record with missing proposalId — it will be ignored in suppression lookups.\n`
    );
  }
  if (!record.repoId) {
    process.stderr.write(
      `[abel-ferreira] Warning: approved state contains a record with missing repoId — it will be ignored in suppression lookups.\n`
    );
  }
  return {
    proposalId: record.proposalId ?? "",
    repoId: record.repoId ?? "",
    repoName: record.repoName ?? "",
    title: record.title ?? "",
    proposalClass: record.proposalClass ?? "unknown",
    state: record.state ?? "suggested",
    decidedAt: record.decidedAt ?? new Date(0).toISOString(),
    rationale: record.rationale ?? "",
    expiresAt: record.expiresAt,
    completedAt: record.completedAt,
    supersededBy: record.supersededBy
  };
}

export function classifyProposalBucket(state: ProposalState): "open" | "closed" | "pending" {
  if (state === "accepted" || state === "postponed") {
    return "open";
  }

  if (state === "suggested") {
    return "pending";
  }

  return "closed";
}
