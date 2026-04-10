import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  ApprovedStateSnapshot,
  DecisionRepoConfig,
  DerivedStateSnapshot,
  ObservedStateSnapshot
} from "../contracts/types.ts";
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
  topFocus: string | null;
  deltas: string[];
}

interface PartialTimelineRecord {
  generatedAt: string;
  observedRepoCount: number | null;
  recommendationCount: number | null;
  approvedProposalCount: number | null;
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

async function listSnapshotFiles(path: string): Promise<string[]> {
  try {
    return (await readdir(path))
      .filter((fileName) => fileName.endsWith(".json"))
      .sort();
  } catch {
    return [];
  }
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
          topFocus: derived.recommendations[0]?.repoName ?? null
        } satisfies PartialTimelineRecord;
      }),
      ...approvedFiles.map(async (fileName) => {
        const approved = normalizeApprovedState(
          await readJsonFile<Partial<ApprovedStateSnapshot>>(join(snapshotsRoot, "approved", fileName))
        );

        return {
          generatedAt: approved.generatedAt,
          observedRepoCount: null,
          recommendationCount: null,
          approvedProposalCount: approved.proposalCount,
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

  const deltas = [
    current.topFocus !== null && current.topFocus !== previousTopFocus
      ? `top focus changed to ${current.topFocus}`
      : null,
    formatCountDelta("repos", current.observedRepoCount, previousObservedRepoCount ?? 0),
    formatCountDelta("recommendations", current.recommendationCount, previousRecommendationCount ?? 0),
    formatCountDelta("approved", current.approvedProposalCount, previousApprovedProposalCount ?? 0)
  ].filter((value): value is string => Boolean(value));

  return deltas.length > 0 ? deltas : ["no material change captured"];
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

      return `
        <article class="card">
          <div class="card-head">
            <h3>${escapeHtml(recommendation.repoName)}</h3>
            <span class="score">Score ${recommendation.score}</span>
          </div>
          <div class="badges">
            <span class="badge">${escapeHtml(recommendation.decisionState)}</span>
            <span class="badge badge-momentum">${escapeHtml(recommendation.momentum)}</span>
            ${staleness ? `<span class="badge">${escapeHtml(staleness)}</span>` : ""}
            ${branchDrift ? `<span class="badge">${escapeHtml(branchDrift)} drift</span>` : ""}
            ${projectType ? `<span class="badge">${escapeHtml(projectType)}</span>` : ""}
          </div>
          <p class="decision"><strong>Decision state:</strong> ${escapeHtml(recommendation.decisionState)}</p>
          <p class="decision"><strong>Proposal class:</strong> ${escapeHtml(recommendation.proposalClass)}</p>
          <p class="decision"><strong>Comparison wins:</strong> ${recommendation.comparisonWins}</p>
          ${
            recommendation.beatsOn.length > 0
              ? `<p class="decision"><strong>Beats on:</strong> ${escapeHtml(recommendation.beatsOn.join(", "))}</p>`
              : ""
          }
          <p class="momentum"><strong>Momentum:</strong> ${escapeHtml(recommendation.momentum)}</p>
          <p class="summary">${escapeHtml(recommendation.summary)}</p>
          <p class="summary"><strong>Why now:</strong> ${escapeHtml(recommendation.whyNow.join(" · "))}</p>
          ${
            recommendation.beats.length > 0
              ? `<p class="summary"><strong>Beats:</strong> ${escapeHtml(recommendation.beats.join(" · "))}</p>`
              : ""
          }
          ${
            recommendation.whyNotNow.length > 0
              ? `<p class="summary"><strong>Why not now:</strong> ${escapeHtml(recommendation.whyNotNow.join(" · "))}</p>`
              : ""
          }
          ${
            recommendation.losesTo.length > 0
              ? `<p class="summary"><strong>Loses to:</strong> ${escapeHtml(recommendation.losesTo.join(" · "))}</p>`
              : ""
          }
          <p class="proposal"><strong>Proposed task:</strong> ${escapeHtml(recommendation.proposalTitle)}</p>
          <p class="decision"><strong>Status:</strong> ${escapeHtml(decision?.state ?? "suggested")}</p>
          <ul class="evidence">
            ${recommendation.evidence.items
              .map(
                (item) =>
                  `<li><strong>${escapeHtml(item.type)}:</strong> ${escapeHtml(item.value)}</li>`
              )
              .join("")}
          </ul>
        </article>
      `;
    })
    .join("\n");
}

function renderApprovedRows(data: DashboardData): string {
  if (data.approved.proposals.length === 0) {
    return '<tr><td colspan="4">No approved decisions recorded yet.</td></tr>';
  }

  return data.approved.proposals
    .map(
      (proposal) => `
        <tr>
          <td>${escapeHtml(proposal.repoName)}</td>
          <td>${escapeHtml(proposal.title)}</td>
          <td>${escapeHtml(proposal.state)}</td>
          <td>${escapeHtml(proposal.decidedAt)}</td>
        </tr>
      `
    )
    .join("\n");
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

      return `
        <tr>
          <td>${escapeHtml(repo.name)}</td>
          <td>${recommendation ? escapeHtml(recommendation.decisionState) : "—"}</td>
          <td>${recommendation ? recommendation.score : "—"}</td>
          <td>${repo.lastCommitAt ? escapeHtml(repo.lastCommitAt) : "—"}</td>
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
    return '<tr><td colspan="6">No historical snapshots recorded yet.</td></tr>';
  }

  return data.timeline
    .map(
      (entry) => `
        <tr>
          <td>${escapeHtml(formatTimestamp(entry.generatedAt))}</td>
          <td>${entry.topFocus ? escapeHtml(entry.topFocus) : "—"}</td>
          <td>${entry.observedRepoCount ?? "—"}</td>
          <td>${entry.recommendationCount ?? "—"}</td>
          <td>${entry.approvedProposalCount ?? "—"}</td>
          <td>${escapeHtml(entry.deltas.join(" · "))}</td>
        </tr>
      `
    )
    .join("\n");
}

export function renderDashboardHtml(data: DashboardData): string {
  const topRecommendation = data.derived.recommendations[0];
  const alternativeReasons =
    data.derived.topFocusContext?.whyNotNext
      .map((alternative) => `${alternative.repoName}: ${alternative.summary}`)
      .join(" | ") ?? "";

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Machiavelli Dashboard</title>
    <style>
      :root {
        color-scheme: dark;
        --bg: #0f1115;
        --panel: #171a21;
        --panel-2: #1e2430;
        --text: #f2f4f8;
        --muted: #aab3c5;
        --accent: #88c0ff;
        --border: #2f3848;
        --success: #8bd3a8;
      }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        font-family: ui-sans-serif, system-ui, sans-serif;
        background: radial-gradient(circle at top, #1c2331 0%, var(--bg) 55%);
        color: var(--text);
      }
      main {
        max-width: 1100px;
        margin: 0 auto;
        padding: 32px 20px 64px;
      }
      .hero, .panel {
        background: rgba(23, 26, 33, 0.92);
        border: 1px solid var(--border);
        border-radius: 20px;
        padding: 24px;
        box-shadow: 0 18px 60px rgba(0, 0, 0, 0.28);
      }
      .hero { margin-bottom: 20px; }
      .muted { color: var(--muted); }
      .grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
        gap: 16px;
      }
      .card {
        background: var(--panel-2);
        border: 1px solid var(--border);
        border-radius: 16px;
        padding: 16px;
      }
      .card-head {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        align-items: baseline;
      }
      .score {
        color: var(--accent);
        font-size: 14px;
      }
      .summary, .proposal, .decision {
        color: var(--muted);
      }
      .momentum {
        color: var(--success);
      }
      .evidence {
        color: var(--muted);
        margin: 12px 0 0;
        padding-left: 18px;
      }
      .badges {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin: 10px 0 12px;
      }
      .badge {
        display: inline-flex;
        align-items: center;
        padding: 4px 10px;
        border-radius: 999px;
        border: 1px solid var(--border);
        background: rgba(136, 192, 255, 0.08);
        color: var(--muted);
        font-size: 12px;
        text-transform: lowercase;
      }
      .badge-momentum {
        color: var(--success);
        border-color: rgba(139, 211, 168, 0.35);
        background: rgba(139, 211, 168, 0.08);
      }
      .panel { margin-top: 20px; overflow-x: auto; }
      table {
        width: 100%;
        border-collapse: collapse;
      }
      th, td {
        text-align: left;
        padding: 12px 10px;
        border-bottom: 1px solid var(--border);
      }
      th { color: var(--muted); font-weight: 600; }
      .stats {
        display: flex;
        flex-wrap: wrap;
        gap: 16px;
        margin-top: 16px;
      }
      .stat {
        min-width: 140px;
        padding: 14px 16px;
        background: var(--panel-2);
        border-radius: 14px;
        border: 1px solid var(--border);
      }
      .stat strong {
        display: block;
        font-size: 24px;
        color: var(--success);
      }
      .empty { color: var(--muted); }
    </style>
  </head>
  <body>
    <main>
      <section class="hero">
        <p class="muted">Machiavelli dashboard</p>
        <h1>What should I work on next?</h1>
        ${
          topRecommendation
            ? `
              <p><strong>${topRecommendation.decisionState === "focus-now" ? "Top focus" : "Top candidate"}:</strong> ${escapeHtml(topRecommendation.repoName)}</p>
              <p class="muted"><strong>Decision state:</strong> ${escapeHtml(topRecommendation.decisionState)}</p>
              <p class="muted"><strong>Proposal class:</strong> ${escapeHtml(topRecommendation.proposalClass)}</p>
              <p class="muted"><strong>Comparison wins:</strong> ${topRecommendation.comparisonWins}</p>
              ${
                topRecommendation.beatsOn.length > 0
                  ? `<p class="muted"><strong>Beats on:</strong> ${escapeHtml(topRecommendation.beatsOn.join(", "))}</p>`
                  : ""
              }
              <p class="muted"><strong>Momentum:</strong> ${escapeHtml(topRecommendation.momentum)}</p>
              <p class="muted">${escapeHtml(topRecommendation.summary)}</p>
              <p class="muted"><strong>Why now:</strong> ${escapeHtml(topRecommendation.whyNow.join(" · "))}</p>
              ${
                alternativeReasons
                  ? `<p class="muted"><strong>Why not the next options:</strong> ${escapeHtml(alternativeReasons)}</p>`
                  : ""
              }
              ${
                topRecommendation.beats.length > 0
                  ? `<p class="muted"><strong>Beats:</strong> ${escapeHtml(topRecommendation.beats.join(" · "))}</p>`
                  : ""
              }
              ${
                topRecommendation.whyNotNow.length > 0
                  ? `<p class="muted"><strong>Why not now:</strong> ${escapeHtml(topRecommendation.whyNotNow.join(" · "))}</p>`
                  : ""
              }
              ${
                topRecommendation.losesTo.length > 0
                  ? `<p class="muted"><strong>Loses to:</strong> ${escapeHtml(topRecommendation.losesTo.join(" · "))}</p>`
                  : ""
              }
              <p class="muted"><strong>Proposed task:</strong> ${escapeHtml(topRecommendation.proposalTitle)}</p>
            `
            : '<p class="muted">No top recommendation available yet.</p>'
        }
        <div class="stats">
          <div class="stat"><span class="muted">Observed repos</span><strong>${data.observed.repoCount}</strong></div>
          <div class="stat"><span class="muted">Recommendations</span><strong>${data.derived.recommendationCount}</strong></div>
          <div class="stat"><span class="muted">Approved decisions</span><strong>${data.approved.proposalCount}</strong></div>
        </div>
      </section>

      <section class="panel">
        <h2>Top recommendations</h2>
        <div class="grid">
          ${renderRecommendationCards(data)}
        </div>
      </section>

      <section class="panel">
        <h2>Observed portfolio state</h2>
        <table>
          <thead>
            <tr>
              <th>Repo</th>
              <th>Decision</th>
              <th>Score</th>
              <th>Last commit</th>
              <th>Staleness</th>
              <th>Branches</th>
              <th>Drift</th>
              <th>Working tree</th>
              <th>Type</th>
              <th>TODO</th>
              <th>FIXME</th>
            </tr>
          </thead>
          <tbody>
            ${renderRepoRows(data)}
          </tbody>
        </table>
      </section>

      <section class="panel">
        <h2>Approved decisions</h2>
        <table>
          <thead>
            <tr>
              <th>Repo</th>
              <th>Proposal</th>
              <th>Status</th>
              <th>Decided at</th>
            </tr>
          </thead>
          <tbody>
            ${renderApprovedRows(data)}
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
              <th>Observed repos</th>
              <th>Recommendations</th>
              <th>Approved</th>
              <th>Delta</th>
            </tr>
          </thead>
          <tbody>
            ${renderTimelineRows(data)}
          </tbody>
        </table>
      </section>
    </main>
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
