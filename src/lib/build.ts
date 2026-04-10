import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  ApprovedProposalRecord,
  ApprovedStateSnapshot,
  DecisionRepoConfig,
  DerivedStateSnapshot,
  ObservedStateSnapshot
} from "../contracts/types.ts";
import { classifyProposalBucket } from "./proposal.ts";
import { normalizeApprovedState } from "./approve.ts";

interface DashboardData {
  observed: ObservedStateSnapshot;
  derived: DerivedStateSnapshot;
  approved: ApprovedStateSnapshot;
  timeline: TimelineEntry[];
}

interface TimelineEntry {
  generatedAt: string;
  observedRepoCount: number | null;
  recommendationCount: number | null;
  approvedProposalCount: number | null;
  openProposalCount: number | null;
  closedProposalCount: number | null;
  topFocus: string | null;
  deltas: string[];
}

interface PartialTimelineRecord {
  generatedAt: string;
  observedRepoCount: number | null;
  recommendationCount: number | null;
  approvedProposalCount: number | null;
  openProposalCount: number | null;
  closedProposalCount: number | null;
  topFocus: string | null;
}

function getEvidenceValue(
  recommendation: DerivedStateSnapshot["recommendations"][number],
  type: string
): string | null {
  return recommendation.evidence.items.find((item) => item.type === type)?.value ?? null;
}

async function readJsonFile<T>(path: string): Promise<T> {
  const raw = await readFile(path, "utf8");
  return JSON.parse(raw) as T;
}

export async function readDashboardData(
  decisionRepoDir: string,
  config: DecisionRepoConfig
): Promise<DashboardData> {
  const [observed, derived, approvedRaw, timeline] = await Promise.all([
    readJsonFile<ObservedStateSnapshot>(join(decisionRepoDir, config.paths.observedCurrent)),
    readJsonFile<DerivedStateSnapshot>(join(decisionRepoDir, config.paths.derivedCurrent)),
    readJsonFile<Partial<ApprovedStateSnapshot>>(join(decisionRepoDir, config.paths.approvedCurrent)),
    readTimeline(decisionRepoDir, config)
  ]);

  const approved = normalizeApprovedState(approvedRaw);
  return { observed, derived, approved, timeline };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatTimestamp(isoDate: string): string {
  const date = new Date(isoDate);

  if (Number.isNaN(date.getTime())) {
    return isoDate;
  }

  return date.toISOString().replace(".000Z", "Z");
}

function formatDate(isoDate: string | undefined): string {
  if (!isoDate) {
    return "—";
  }

  const date = new Date(isoDate);

  if (Number.isNaN(date.getTime())) {
    return isoDate;
  }

  return date.toISOString().slice(0, 10);
}

async function listSnapshotFiles(path: string): Promise<string[]> {
  try {
    return (await readdir(path))
      .filter((fileName) => fileName.endsWith(".json"))
      .sort();
  } catch {
    return [];
  }
}

function computeProposalBucketCounts(proposals: ApprovedProposalRecord[]): {
  open: number;
  closed: number;
} {
  let open = 0;
  let closed = 0;

  for (const proposal of proposals) {
    const bucket = classifyProposalBucket(proposal.state);

    if (bucket === "open") {
      open += 1;
    } else if (bucket === "closed") {
      closed += 1;
    }
  }

  return { open, closed };
}

async function readTimeline(
  decisionRepoDir: string,
  config: DecisionRepoConfig
): Promise<TimelineEntry[]> {
  const snapshotsRoot = join(decisionRepoDir, config.paths.snapshotsDir);
  const [observedFiles, derivedFiles, approvedFiles] = await Promise.all([
    listSnapshotFiles(join(snapshotsRoot, "observed")),
    listSnapshotFiles(join(snapshotsRoot, "derived")),
    listSnapshotFiles(join(snapshotsRoot, "approved"))
  ]);

  const rawEntries = (
    await Promise.all([
      ...observedFiles.map(async (fileName) => {
        const observed = await readJsonFile<ObservedStateSnapshot>(
          join(snapshotsRoot, "observed", fileName)
        );

        return {
          generatedAt: observed.generatedAt,
          observedRepoCount: observed.repoCount,
          recommendationCount: null,
          approvedProposalCount: null,
          openProposalCount: null,
          closedProposalCount: null,
          topFocus: null
        } satisfies PartialTimelineRecord;
      }),
      ...derivedFiles.map(async (fileName) => {
        const derived = await readJsonFile<DerivedStateSnapshot>(join(snapshotsRoot, "derived", fileName));

        return {
          generatedAt: derived.generatedAt,
          observedRepoCount: null,
          recommendationCount: derived.recommendationCount,
          approvedProposalCount: null,
          openProposalCount: null,
          closedProposalCount: null,
          topFocus: derived.recommendations[0]?.repoName ?? null
        } satisfies PartialTimelineRecord;
      }),
      ...approvedFiles.map(async (fileName) => {
        const approved = normalizeApprovedState(
          await readJsonFile<Partial<ApprovedStateSnapshot>>(join(snapshotsRoot, "approved", fileName))
        );
        const { open, closed } = computeProposalBucketCounts(approved.proposals);

        return {
          generatedAt: approved.generatedAt,
          observedRepoCount: null,
          recommendationCount: null,
          approvedProposalCount: approved.proposalCount,
          openProposalCount: open,
          closedProposalCount: closed,
          topFocus: null
        } satisfies PartialTimelineRecord;
      })
    ])
  ).sort((left, right) => right.generatedAt.localeCompare(left.generatedAt));

  const groupedEntries: PartialTimelineRecord[] = [];

  for (const entry of rawEntries) {
    const current = groupedEntries[groupedEntries.length - 1];

    if (current && shouldMergeTimelineRecords(current, entry)) {
      groupedEntries[groupedEntries.length - 1] = mergeTimelineRecords(current, entry);
      continue;
    }

    groupedEntries.push(entry);
  }

  const entries = groupedEntries.slice(0, 8).map((entry) => ({
    ...entry,
    deltas: []
  }));

  return entries.map((entry, index) => ({
    ...entry,
    deltas: createTimelineDeltas(entry, entries[index + 1] ?? null, entries, index)
  }));
}

function hasFieldConflict(current: PartialTimelineRecord, next: PartialTimelineRecord): boolean {
  return (
    (current.observedRepoCount !== null && next.observedRepoCount !== null) ||
    (current.recommendationCount !== null && next.recommendationCount !== null) ||
    (current.approvedProposalCount !== null && next.approvedProposalCount !== null) ||
    (current.topFocus !== null && next.topFocus !== null)
  );
}

function shouldMergeTimelineRecords(current: PartialTimelineRecord, next: PartialTimelineRecord): boolean {
  const currentTime = new Date(current.generatedAt).getTime();
  const nextTime = new Date(next.generatedAt).getTime();

  if (Number.isNaN(currentTime) || Number.isNaN(nextTime)) {
    return false;
  }

  return Math.abs(currentTime - nextTime) <= 2000 && !hasFieldConflict(current, next);
}

function mergeTimelineRecords(
  current: PartialTimelineRecord,
  next: PartialTimelineRecord
): PartialTimelineRecord {
  return {
    generatedAt: current.generatedAt > next.generatedAt ? current.generatedAt : next.generatedAt,
    observedRepoCount: current.observedRepoCount ?? next.observedRepoCount,
    recommendationCount: current.recommendationCount ?? next.recommendationCount,
    approvedProposalCount: current.approvedProposalCount ?? next.approvedProposalCount,
    openProposalCount: current.openProposalCount ?? next.openProposalCount,
    closedProposalCount: current.closedProposalCount ?? next.closedProposalCount,
    topFocus: current.topFocus ?? next.topFocus
  };
}

function formatCountDelta(label: string, current: number | null, previous: number | null): string | null {
  if (current === null || previous === null || current === previous) {
    return null;
  }

  const delta = current - previous;
  const sign = delta > 0 ? "+" : "";
  return `${label} ${sign}${delta}`;
}

function findPreviousValue<T>(
  entries: TimelineEntry[],
  startIndex: number,
  selector: (entry: TimelineEntry) => T | null
): T | null {
  for (let index = startIndex + 1; index < entries.length; index += 1) {
    const value = selector(entries[index]);

    if (value !== null) {
      return value;
    }
  }

  return null;
}

function createTimelineDeltas(
  current: TimelineEntry,
  previous: TimelineEntry | null,
  entries: TimelineEntry[],
  index: number
): string[] {
  if (!previous) {
    return ["latest recorded state"];
  }

  const previousTopFocus = findPreviousValue(entries, index, (entry) => entry.topFocus);
  const previousObservedRepoCount = findPreviousValue(entries, index, (entry) => entry.observedRepoCount);
  const previousRecommendationCount = findPreviousValue(
    entries,
    index,
    (entry) => entry.recommendationCount
  );
  const previousApprovedProposalCount = findPreviousValue(
    entries,
    index,
    (entry) => entry.approvedProposalCount
  );
  const previousOpenProposalCount = findPreviousValue(entries, index, (entry) => entry.openProposalCount);

  const deltas = [
    current.topFocus !== null && current.topFocus !== previousTopFocus
      ? `top focus changed to ${current.topFocus}`
      : null,
    formatCountDelta("repos", current.observedRepoCount, previousObservedRepoCount ?? 0),
    formatCountDelta("recommendations", current.recommendationCount, previousRecommendationCount ?? 0),
    formatCountDelta("approved", current.approvedProposalCount, previousApprovedProposalCount ?? 0),
    formatCountDelta("open proposals", current.openProposalCount, previousOpenProposalCount ?? 0)
  ].filter((value): value is string => Boolean(value));

  return deltas.length > 0 ? deltas : ["no material change captured"];
}

const EVIDENCE_GROUPS: Record<string, string> = {
  decision_state: "Decision",
  activation: "Decision",
  value: "Decision",
  readiness: "Decision",
  momentum: "Decision",
  manual_priority: "Config",
  strategic_value: "Config",
  expected_upside: "Config",
  risk_if_ignored: "Config",
  resume_cost: "Config",
  next_task_known: "Config",
  deadline: "Config",
  blocked: "Config",
  project_role: "Config",
  focus_hold: "Config",
  working_tree: "Repo state",
  fixme_count: "Repo state",
  todo_count: "Repo state",
  last_commit: "Repo state",
  staleness: "Repo state",
  branch_drift: "Repo state",
  project_type: "Repo state",
  primary_language: "Repo state",
  commit_activity: "Repo state",
  workflow_signals: "Signals",
  readme_status: "Signals",
  claude_status: "Signals",
  manifest_version: "Signals",
  latest_tag: "Signals",
  dep_boost: "Dependencies",
  dep_penalty: "Dependencies"
};

function groupEvidenceItems(
  items: DerivedStateSnapshot["recommendations"][number]["evidence"]["items"]
): string {
  const groups = new Map<string, typeof items>();

  for (const item of items) {
    const group = EVIDENCE_GROUPS[item.type] ?? "Other";
    const existing = groups.get(group) ?? [];
    existing.push(item);
    groups.set(group, existing);
  }

  return Array.from(groups.entries())
    .map(
      ([group, groupItems]) => `
      <li class="evidence-group">
        <span class="evidence-group-label">${escapeHtml(group)}</span>
        <ul class="evidence-inner">
          ${groupItems
            .map(
              (item) =>
                `<li><span class="evidence-key">${escapeHtml(item.type)}</span> <span class="evidence-val">${escapeHtml(item.value)}</span></li>`
            )
            .join("")}
        </ul>
      </li>
    `
    )
    .join("");
}

function renderSuppressionBadge(
  suppression: DerivedStateSnapshot["recommendations"][number]["suppressionStatus"]
): string {
  if (!suppression?.isSuppressed) {
    return "";
  }

  const label =
    suppression.reason === "postponed" && suppression.expiresAt
      ? `postponed · returns ${formatDate(suppression.expiresAt)}`
      : `${suppression.reason ?? "suppressed"} · open proposal`;

  return `<span class="badge badge-suppressed">${escapeHtml(label)}</span>`;
}

function renderConfidenceBadge(level: "high" | "medium" | "low"): string {
  return `<span class="badge badge-confidence badge-confidence-${escapeHtml(level)}">${escapeHtml(level)} confidence</span>`;
}

function renderRecommendationCards(data: DashboardData): string {
  if (data.derived.recommendations.length === 0) {
    return '<p class="empty">No recommendations available yet.</p>';
  }

  return data.derived.recommendations
    .slice(0, 5)
    .map((recommendation) => {
      const decision = data.approved.proposals.find(
        (proposal) => proposal.proposalId === recommendation.proposalId
      );
      const staleness = getEvidenceValue(recommendation, "staleness");
      const branchDrift = getEvidenceValue(recommendation, "branch_drift");
      const projectType = getEvidenceValue(recommendation, "project_type");
      const isSuppressed = recommendation.suppressionStatus?.isSuppressed === true;
      const confidence = recommendation.confidenceLevel ?? "medium";

      return `
        <article class="card${isSuppressed ? " card-suppressed" : ""}">
          <div class="card-head">
            <h3>${escapeHtml(recommendation.repoName)}</h3>
            <span class="score">focus-now</span>
          </div>
          <div class="badges">
            <span class="badge">${escapeHtml(recommendation.decisionState)}</span>
            <span class="badge badge-momentum">${escapeHtml(recommendation.momentum)}</span>
            ${renderConfidenceBadge(confidence)}
            ${renderSuppressionBadge(recommendation.suppressionStatus)}
            ${staleness ? `<span class="badge">${escapeHtml(staleness)}</span>` : ""}
            ${branchDrift ? `<span class="badge">${escapeHtml(branchDrift)} drift</span>` : ""}
            ${projectType ? `<span class="badge">${escapeHtml(projectType)}</span>` : ""}
          </div>
          <div class="card-body">
            <p><strong>Proposal class:</strong> ${escapeHtml(recommendation.proposalClass)}</p>
            <p><strong>Wins:</strong> ${recommendation.comparisonWins}${recommendation.beatsOn.length > 0 ? ` · beats on ${escapeHtml(recommendation.beatsOn.join(", "))}` : ""}</p>
            <p><strong>Why now:</strong> ${escapeHtml(recommendation.whyNow.join(" · "))}</p>
            ${
              recommendation.whyNotNow.length > 0
                ? `<p><strong>Why not now:</strong> ${escapeHtml(recommendation.whyNotNow.join(" · "))}</p>`
                : ""
            }
            ${
              recommendation.losesTo.length > 0
                ? `<p><strong>Behind:</strong> ${escapeHtml(recommendation.losesTo.join(" · "))}</p>`
                : ""
            }
          </div>
          <div class="card-task">
            ${escapeHtml(recommendation.proposalTitle)}
            <span class="state-badge state-${escapeHtml(decision?.state ?? "suggested")}" style="margin-left:8px">${escapeHtml(decision?.state ?? "suggested")}</span>
          </div>
          <details class="evidence-details">
            <summary>Evidence (${recommendation.evidence.items.length} signals)</summary>
            <ul class="evidence">
              ${groupEvidenceItems(recommendation.evidence.items)}
            </ul>
          </details>
        </article>
      `;
    })
    .join("\n");
}

function renderProposalLifecycleSection(data: DashboardData): string {
  const proposals = data.approved.proposals;

  if (proposals.length === 0) {
    return '<tr><td colspan="5">No approved decisions recorded yet.</td></tr>';
  }

  const open = proposals.filter((p) => classifyProposalBucket(p.state) === "open");
  const closed = proposals.filter((p) => classifyProposalBucket(p.state) === "closed");

  const renderRow = (proposal: ApprovedProposalRecord) => `
    <tr class="proposal-${classifyProposalBucket(proposal.state)}">
      <td>${escapeHtml(proposal.repoName)}</td>
      <td>${escapeHtml(proposal.title)}</td>
      <td>${escapeHtml(proposal.proposalClass)}</td>
      <td><span class="state-badge state-${escapeHtml(proposal.state)}">${escapeHtml(proposal.state)}</span></td>
      <td>${proposal.expiresAt ? escapeHtml(formatDate(proposal.expiresAt)) : escapeHtml(formatDate(proposal.decidedAt))}</td>
    </tr>
  `;

  const openRows =
    open.length > 0
      ? `<tr class="section-header"><td colspan="5"><strong>Open (${open.length})</strong></td></tr>${open.map(renderRow).join("")}`
      : "";

  const closedRows =
    closed.length > 0
      ? `<tr class="section-header"><td colspan="5"><strong>Closed (${closed.length})</strong></td></tr>${closed.map(renderRow).join("")}`
      : "";

  return `${openRows}${closedRows}`;
}

function renderRepoRows(data: DashboardData): string {
  if (data.observed.repos.length === 0) {
    return '<tr><td colspan="11">No repos scanned yet.</td></tr>';
  }

  return data.observed.repos
    .map((repo) => {
      const recommendation = data.derived.recommendations.find((entry) => entry.repoId === repo.id);
      const staleness = recommendation ? getEvidenceValue(recommendation, "staleness") : null;
      const branchDrift = recommendation ? getEvidenceValue(recommendation, "branch_drift") : null;
      const confidenceClass = recommendation?.confidenceLevel === "low" ? " confidence-low" : "";

      return `
        <tr class="${confidenceClass}">
          <td>${escapeHtml(repo.name)}</td>
          <td>${recommendation ? escapeHtml(recommendation.decisionState) : "—"}</td>
          <td>${recommendation ? recommendation.score : "—"}</td>
          <td>${repo.lastCommitAt ? escapeHtml(repo.lastCommitAt.slice(0, 10)) : "—"}</td>
          <td>${escapeHtml(staleness ?? "unknown")}</td>
          <td>${repo.branchCount}</td>
          <td>${escapeHtml(branchDrift ?? "none")}</td>
          <td>${repo.isDirty ? "dirty" : "clean"}</td>
          <td>${escapeHtml(repo.projectType)}</td>
          <td>${repo.todoCount}</td>
          <td>${repo.fixmeCount}</td>
        </tr>
      `;
    })
    .join("\n");
}

function renderTimelineRows(data: DashboardData): string {
  if (data.timeline.length === 0) {
    return '<tr><td colspan="7">No historical snapshots recorded yet.</td></tr>';
  }

  return data.timeline
    .map(
      (entry) => `
        <tr>
          <td>${escapeHtml(formatTimestamp(entry.generatedAt))}</td>
          <td>${entry.topFocus ? escapeHtml(entry.topFocus) : "—"}</td>
          <td>${entry.observedRepoCount ?? "—"}</td>
          <td>${entry.recommendationCount ?? "—"}</td>
          <td>${entry.openProposalCount ?? "—"}</td>
          <td>${entry.closedProposalCount ?? "—"}</td>
          <td>${escapeHtml(entry.deltas.join(" · "))}</td>
        </tr>
      `
    )
    .join("\n");
}

function renderHero(data: DashboardData): string {
  const openProposals = data.approved.proposals.filter(
    (p) => classifyProposalBucket(p.state) === "open" && p.state === "accepted"
  );
  const postponed = data.approved.proposals.filter((p) => p.state === "postponed");
  const unsuppressedTop = data.derived.recommendations.find(
    (r) => r.decisionState === "focus-now" && !r.suppressionStatus?.isSuppressed
  );
  const topRecommendation = data.derived.recommendations[0];
  const alternativeReasons =
    data.derived.topFocusContext?.whyNotNext
      .map((alternative) => `${alternative.repoName}: ${alternative.summary}`)
      .join(" | ") ?? "";
  const suppressedCount = data.derived.suppressedProposals.length;

  const workingOnNow =
    openProposals.length > 0
      ? `<div class="hero-section">
          <p class="section-label">Working on now</p>
          <ul class="hero-list">
            ${openProposals
              .map(
                (p) =>
                  `<li><strong>${escapeHtml(p.repoName)}</strong> — ${escapeHtml(p.title)}</li>`
              )
              .join("")}
          </ul>
        </div>`
      : "";

  const onHold =
    postponed.length > 0
      ? `<div class="hero-section">
          <p class="section-label muted">On hold</p>
          <ul class="hero-list muted">
            ${postponed
              .map(
                (p) =>
                  `<li>${escapeHtml(p.repoName)} — returns ${escapeHtml(formatDate(p.expiresAt))}</li>`
              )
              .join("")}
          </ul>
        </div>`
      : "";

  const nextUp = unsuppressedTop
    ? `<div class="hero-section">
        <p class="section-label">Next up</p>
        <p><strong>${escapeHtml(unsuppressedTop.repoName)}</strong>${unsuppressedTop.decisionState !== "focus-now" ? ` (${escapeHtml(unsuppressedTop.decisionState)})` : ""}</p>
        <p class="muted">${escapeHtml(unsuppressedTop.proposalTitle)}</p>
        <p class="muted"><strong>Why now:</strong> ${escapeHtml(unsuppressedTop.whyNow.join(" · "))}</p>
        ${alternativeReasons ? `<p class="muted"><strong>Why not the next options:</strong> ${escapeHtml(alternativeReasons)}</p>` : ""}
      </div>`
    : topRecommendation && !unsuppressedTop
      ? `<div class="hero-section">
          <p class="section-label muted">All top repos have open proposals</p>
          <p class="muted">Complete or dismiss open proposals to unlock new recommendations.</p>
        </div>`
      : !topRecommendation
        ? '<p class="muted">No top recommendation available yet.</p>'
        : "";

  return `
    ${workingOnNow}
    ${nextUp}
    ${onHold}
    ${suppressedCount > 0 ? `<p class="muted suppressed-note">${suppressedCount} proposal${suppressedCount === 1 ? "" : "s"} suppressed by open decisions.</p>` : ""}
    <div class="stats">
      <div class="stat"><span class="muted">Observed repos</span><strong>${data.observed.repoCount}</strong></div>
      <div class="stat"><span class="muted">Recommendations</span><strong>${data.derived.recommendationCount}</strong></div>
      <div class="stat"><span class="muted">Open proposals</span><strong>${openProposals.length}</strong></div>
      <div class="stat"><span class="muted">Total decisions</span><strong>${data.approved.proposalCount}</strong></div>
    </div>
  `;
}

export function renderDashboardHtml(data: DashboardData): string {
  const generatedAt = data.derived.generatedAt
    ? new Date(data.derived.generatedAt).toUTCString()
    : "";

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>abel-ferreira — Portfolio intelligence</title>
    <meta name="description" content="Portfolio intelligence dashboard. Ranked recommendations for where your attention should go next." />
    <meta property="og:title" content="abel-ferreira — What should I work on next?" />
    <meta property="og:description" content="Ranked recommendations with evidence. Built by the abel-ferreira decision engine." />
    <link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>⚖️</text></svg>" />
    <style>
      :root {
        color-scheme: dark;
        --bg: #0d1017;
        --panel: #141820;
        --panel-2: #1a2030;
        --text: #eef1f7;
        --muted: #8a96ae;
        --accent: #7eb8ff;
        --accent-dim: rgba(126, 184, 255, 0.12);
        --border: #252e40;
        --border-strong: #2e3a50;
        --success: #7ecf9e;
        --warning: #f0c070;
        --danger: #e87878;
        --radius: 18px;
        --radius-sm: 10px;
      }
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body {
        font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
        background: var(--bg);
        color: var(--text);
        font-size: 14px;
        line-height: 1.6;
        min-height: 100vh;
      }
      a { color: var(--accent); text-decoration: none; }
      a:hover { text-decoration: underline; }

      /* ── site header ──────────────────────────────── */
      .site-header {
        border-bottom: 1px solid var(--border);
        background: rgba(13, 16, 23, 0.92);
        backdrop-filter: blur(12px);
        position: sticky;
        top: 0;
        z-index: 10;
      }
      .site-header-inner {
        max-width: 1160px;
        margin: 0 auto;
        padding: 0 20px;
        height: 52px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
      }
      .wordmark {
        font-size: 15px;
        font-weight: 700;
        letter-spacing: -0.01em;
        color: var(--text);
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .wordmark-icon { font-size: 18px; }
      .header-meta { font-size: 12px; color: var(--muted); }

      /* ── layout ───────────────────────────────────── */
      main {
        max-width: 1160px;
        margin: 0 auto;
        padding: 28px 20px 72px;
        display: flex;
        flex-direction: column;
        gap: 16px;
      }

      /* ── typography ───────────────────────────────── */
      h1 {
        font-size: 26px;
        font-weight: 800;
        letter-spacing: -0.02em;
        line-height: 1.2;
        margin-bottom: 20px;
      }
      h2 {
        font-size: 14px;
        font-weight: 700;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--muted);
        margin-bottom: 16px;
      }
      h3 { font-size: 15px; font-weight: 600; }
      p { margin: 5px 0; }
      .muted { color: var(--muted); }

      /* ── panels ───────────────────────────────────── */
      .hero, .panel {
        background: var(--panel);
        border: 1px solid var(--border);
        border-radius: var(--radius);
        padding: 24px;
      }
      .hero {
        background: linear-gradient(135deg, #141c2e 0%, var(--panel) 60%);
        border-color: var(--border-strong);
      }

      /* ── hero internals ───────────────────────────── */
      .hero-eyebrow {
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        color: var(--accent);
        margin-bottom: 8px;
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .hero-eyebrow::before {
        content: '';
        display: inline-block;
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: var(--accent);
      }
      .hero-section { margin-bottom: 22px; }
      .section-label {
        font-size: 10px;
        font-weight: 700;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        color: var(--accent);
        margin-bottom: 8px;
      }
      .hero-list { margin: 6px 0 0 0; list-style: none; }
      .hero-list li {
        margin: 6px 0;
        padding: 8px 12px;
        background: var(--accent-dim);
        border: 1px solid rgba(126, 184, 255, 0.15);
        border-radius: var(--radius-sm);
        font-size: 14px;
      }
      .suppressed-note { font-size: 12px; color: var(--muted); margin-top: 10px; }

      /* ── stats ────────────────────────────────────── */
      .stats {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
        margin-top: 20px;
        padding-top: 20px;
        border-top: 1px solid var(--border);
      }
      .stat {
        flex: 1;
        min-width: 110px;
        padding: 12px 16px;
        background: rgba(255, 255, 255, 0.03);
        border-radius: var(--radius-sm);
        border: 1px solid var(--border);
      }
      .stat span { font-size: 11px; color: var(--muted); display: block; letter-spacing: 0.03em; }
      .stat strong { display: block; font-size: 24px; font-weight: 800; color: var(--text); margin-top: 4px; letter-spacing: -0.02em; }

      /* ── recommendation cards ─────────────────────── */
      .grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
        gap: 14px;
      }
      .card {
        background: var(--panel-2);
        border: 1px solid var(--border);
        border-radius: 14px;
        padding: 18px;
        transition: border-color 0.15s;
      }
      .card:hover { border-color: var(--border-strong); }
      .card-suppressed {
        border-color: rgba(240, 192, 112, 0.25);
        opacity: 0.7;
      }
      .card-head {
        display: flex;
        justify-content: space-between;
        gap: 10px;
        align-items: flex-start;
        margin-bottom: 10px;
      }
      .card-head h3 { line-height: 1.3; }
      .score {
        font-size: 11px;
        color: var(--muted);
        white-space: nowrap;
        padding: 2px 7px;
        border: 1px solid var(--border);
        border-radius: 999px;
        flex-shrink: 0;
      }
      .card-body { font-size: 13px; }
      .card-body p { margin: 5px 0; color: var(--muted); }
      .card-body strong { color: var(--text); }
      .card-task {
        margin: 10px 0 0;
        padding: 8px 10px;
        background: rgba(255,255,255,0.03);
        border-left: 2px solid var(--accent);
        border-radius: 0 6px 6px 0;
        font-size: 13px;
        color: var(--text);
      }

      /* ── evidence ─────────────────────────────────── */
      .evidence { list-style: none; margin-top: 8px; }
      .evidence-group { margin-bottom: 8px; }
      .evidence-group-label {
        font-size: 10px;
        font-weight: 700;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: var(--accent);
        display: block;
        margin-bottom: 3px;
      }
      .evidence-inner { list-style: none; padding-left: 8px; }
      .evidence-inner li { font-size: 12px; color: var(--muted); margin: 2px 0; }
      .evidence-key { color: var(--text); opacity: 0.55; margin-right: 4px; }
      .evidence-val { color: var(--muted); }
      .evidence-details { margin-top: 12px; }
      .evidence-details summary {
        cursor: pointer;
        font-size: 12px;
        color: var(--muted);
        user-select: none;
        opacity: 0.7;
      }
      .evidence-details summary:hover { opacity: 1; }

      /* ── badges ───────────────────────────────────── */
      .badges {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
        margin: 8px 0 12px;
      }
      .badge {
        display: inline-flex;
        align-items: center;
        padding: 2px 8px;
        border-radius: 999px;
        border: 1px solid var(--border);
        background: rgba(255,255,255,0.04);
        color: var(--muted);
        font-size: 11px;
        text-transform: lowercase;
        white-space: nowrap;
      }
      .badge-momentum { color: var(--success); border-color: rgba(126, 207, 158, 0.3); background: rgba(126, 207, 158, 0.07); }
      .badge-suppressed { color: var(--warning); border-color: rgba(240, 192, 112, 0.3); background: rgba(240, 192, 112, 0.07); }
      .badge-confidence-high { color: var(--success); border-color: rgba(126, 207, 158, 0.25); }
      .badge-confidence-medium { color: var(--muted); }
      .badge-confidence-low { color: var(--danger); border-color: rgba(232, 120, 120, 0.25); }

      /* ── state badges ─────────────────────────────── */
      .state-badge {
        display: inline-block;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 11px;
        border: 1px solid var(--border);
        color: var(--muted);
      }
      .state-accepted { color: var(--success); border-color: rgba(126, 207, 158, 0.3); background: rgba(126, 207, 158, 0.07); }
      .state-postponed { color: var(--warning); border-color: rgba(240, 192, 112, 0.3); background: rgba(240, 192, 112, 0.07); }
      .state-completed { color: var(--accent); border-color: rgba(126, 184, 255, 0.3); background: rgba(126, 184, 255, 0.07); }
      .state-dismissed, .state-outdated { color: var(--danger); border-color: rgba(232, 120, 120, 0.3); background: rgba(232, 120, 120, 0.07); }

      /* ── tables ───────────────────────────────────── */
      .panel { overflow-x: auto; }
      .panel-controls {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-bottom: 14px;
        align-items: center;
      }
      .filter-input {
        background: var(--panel-2);
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        color: var(--text);
        font-size: 13px;
        padding: 6px 12px;
        outline: none;
        min-width: 180px;
        transition: border-color 0.15s;
      }
      .filter-input:focus { border-color: var(--accent); }
      .filter-input::placeholder { color: var(--muted); opacity: 0.6; }
      .sort-btn {
        background: transparent;
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        color: var(--muted);
        font-size: 12px;
        padding: 5px 12px;
        cursor: pointer;
        transition: color 0.1s, border-color 0.1s;
      }
      .sort-btn:hover { color: var(--text); border-color: var(--accent); }
      table { width: 100%; border-collapse: collapse; }
      th {
        text-align: left;
        padding: 8px 10px;
        border-bottom: 1px solid var(--border-strong);
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--muted);
        cursor: pointer;
        user-select: none;
        white-space: nowrap;
      }
      th:hover { color: var(--text); }
      td {
        text-align: left;
        padding: 10px 10px;
        border-bottom: 1px solid var(--border);
        font-size: 13px;
        white-space: nowrap;
      }
      tbody tr:hover td { background: rgba(255, 255, 255, 0.02); }
      tbody tr:last-child td { border-bottom: none; }
      .section-header td {
        padding: 10px 10px 4px;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--accent);
        background: rgba(126, 184, 255, 0.04);
        border-bottom: none;
      }
      .confidence-low td:first-child::after {
        content: " ⚠";
        color: var(--danger);
        font-size: 11px;
      }
      .empty { color: var(--muted); padding: 8px 0; }

      /* ── footer ───────────────────────────────────── */
      .site-footer {
        border-top: 1px solid var(--border);
        margin-top: 32px;
      }
      .site-footer-inner {
        max-width: 1160px;
        margin: 0 auto;
        padding: 20px 20px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        font-size: 12px;
        color: var(--muted);
      }

      /* ── responsive ───────────────────────────────── */
      @media (max-width: 640px) {
        .site-header-inner { height: 46px; }
        main { padding: 16px 12px 56px; gap: 12px; }
        h1 { font-size: 21px; }
        .hero, .panel { padding: 16px; border-radius: 14px; }
        .grid { grid-template-columns: 1fr; }
        .stat { min-width: 80px; }
        .stat strong { font-size: 20px; }
        .panel-controls { flex-direction: column; align-items: stretch; }
        .filter-input { width: 100%; min-width: unset; }
        th, td { padding: 8px 8px; font-size: 12px; }
        .site-footer-inner { flex-direction: column; align-items: flex-start; gap: 4px; }
      }
    </style>
  </head>
  <body>
    <header class="site-header">
      <div class="site-header-inner">
        <div class="wordmark">
          <span class="wordmark-icon">⚖️</span>
          abel-ferreira
        </div>
        ${generatedAt ? `<span class="header-meta">Updated ${escapeHtml(generatedAt)}</span>` : ""}
      </div>
    </header>
    <main>
      <section class="hero">
        <div class="hero-eyebrow">Portfolio intelligence</div>
        <h1>What should I work on next?</h1>
        ${renderHero(data)}
      </section>

      <section class="panel">
        <h2>Top recommendations</h2>
        <div class="grid">
          ${renderRecommendationCards(data)}
        </div>
      </section>

      <section class="panel">
        <h2>Proposal lifecycle</h2>
        <table>
          <thead>
            <tr>
              <th>Repo</th>
              <th>Proposal</th>
              <th>Class</th>
              <th>Status</th>
              <th>Date</th>
            </tr>
          </thead>
          <tbody>
            ${renderProposalLifecycleSection(data)}
          </tbody>
        </table>
      </section>

      <section class="panel" id="portfolio-section">
        <h2>Observed portfolio state</h2>
        <div class="panel-controls">
          <input
            class="filter-input"
            id="portfolio-filter"
            placeholder="Filter repos…"
            oninput="filterPortfolio(this.value)"
            aria-label="Filter portfolio table"
          />
          <button class="sort-btn" onclick="sortPortfolio('name')">Name</button>
          <button class="sort-btn" onclick="sortPortfolio('score')">Score ↓</button>
          <button class="sort-btn" onclick="sortPortfolio('staleness')">Staleness</button>
          <button class="sort-btn" onclick="sortPortfolio('todo')">TODO ↓</button>
        </div>
        <table id="portfolio-table">
          <thead>
            <tr>
              <th onclick="sortPortfolio('name')">Repo</th>
              <th onclick="sortPortfolio('decision')">Decision</th>
              <th onclick="sortPortfolio('score')">Score</th>
              <th>Last commit</th>
              <th onclick="sortPortfolio('staleness')">Staleness</th>
              <th>Branches</th>
              <th>Drift</th>
              <th>Working tree</th>
              <th>Type</th>
              <th onclick="sortPortfolio('todo')">TODO</th>
              <th onclick="sortPortfolio('fixme')">FIXME</th>
            </tr>
          </thead>
          <tbody id="portfolio-body">
            ${renderRepoRows(data)}
          </tbody>
        </table>
      </section>

      <section class="panel">
        <h2>Decision timeline</h2>
        <table>
          <thead>
            <tr>
              <th>Snapshot</th>
              <th>Top focus</th>
              <th>Repos</th>
              <th>Recommendations</th>
              <th>Open proposals</th>
              <th>Closed</th>
              <th>Delta</th>
            </tr>
          </thead>
          <tbody>
            ${renderTimelineRows(data)}
          </tbody>
        </table>
      </section>
    </main>
    <footer class="site-footer">
      <div class="site-footer-inner">
        <span>Built by <a href="https://github.com/scka-de/abel-ferreira">abel-ferreira</a> — portfolio intelligence for builders</span>
        ${generatedAt ? `<span>${escapeHtml(generatedAt)}</span>` : ""}
      </div>
    </footer>
    <script>
      function filterPortfolio(query) {
        const q = query.toLowerCase();
        const rows = document.querySelectorAll('#portfolio-body tr');
        for (const row of rows) {
          const text = row.textContent.toLowerCase();
          row.style.display = !q || text.includes(q) ? '' : 'none';
        }
      }

      let sortDir = {};
      function sortPortfolio(col) {
        sortDir[col] = sortDir[col] === 'asc' ? 'desc' : 'asc';
        const asc = sortDir[col] === 'asc';
        const colMap = { name: 0, decision: 1, score: 2, staleness: 4, todo: 9, fixme: 10 };
        const idx = colMap[col];
        if (idx === undefined) return;
        const tbody = document.getElementById('portfolio-body');
        const rows = Array.from(tbody.querySelectorAll('tr'));
        rows.sort((a, b) => {
          const av = a.cells[idx]?.textContent?.trim() ?? '';
          const bv = b.cells[idx]?.textContent?.trim() ?? '';
          const an = parseFloat(av);
          const bn = parseFloat(bv);
          if (!isNaN(an) && !isNaN(bn)) return asc ? an - bn : bn - an;
          return asc ? av.localeCompare(bv) : bv.localeCompare(av);
        });
        for (const row of rows) tbody.appendChild(row);
      }
    </script>
  </body>
</html>
`;
}

export async function writeDashboard(
  decisionRepoDir: string,
  config: DecisionRepoConfig,
  html: string
): Promise<string> {
  const siteDir = join(decisionRepoDir, config.paths.siteDir);
  await mkdir(siteDir, { recursive: true });

  const outputPath = join(siteDir, "index.html");
  await writeFile(outputPath, html, "utf8");
  return outputPath;
}
