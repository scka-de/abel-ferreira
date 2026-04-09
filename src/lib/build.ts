import { mkdir, readFile, writeFile } from "node:fs/promises";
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
}

async function readJsonFile<T>(path: string): Promise<T> {
  const raw = await readFile(path, "utf8");
  return JSON.parse(raw) as T;
}

export async function readDashboardData(
  decisionRepoDir: string,
  config: DecisionRepoConfig
): Promise<DashboardData> {
  const [observed, derived, approvedRaw] = await Promise.all([
    readJsonFile<ObservedStateSnapshot>(join(decisionRepoDir, config.paths.observedCurrent)),
    readJsonFile<DerivedStateSnapshot>(join(decisionRepoDir, config.paths.derivedCurrent)),
    readJsonFile<Partial<ApprovedStateSnapshot>>(join(decisionRepoDir, config.paths.approvedCurrent))
  ]);

  const approved = normalizeApprovedState(approvedRaw);
  return { observed, derived, approved };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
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

      return `
        <article class="card">
          <div class="card-head">
            <h3>${escapeHtml(recommendation.repoName)}</h3>
            <span class="score">Score ${recommendation.score}</span>
          </div>
          <p class="momentum"><strong>Momentum:</strong> ${escapeHtml(recommendation.momentum)}</p>
          <p class="summary">${escapeHtml(recommendation.summary)}</p>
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
    return '<tr><td colspan="6">No repos scanned yet.</td></tr>';
  }

  return data.observed.repos
    .map((repo) => {
      const recommendation = data.derived.recommendations.find((entry) => entry.repoId === repo.id);

      return `
        <tr>
          <td>${escapeHtml(repo.name)}</td>
          <td>${recommendation ? recommendation.score : "—"}</td>
          <td>${repo.lastCommitAt ? escapeHtml(repo.lastCommitAt) : "—"}</td>
          <td>${repo.branchCount}</td>
          <td>${repo.todoCount}</td>
          <td>${repo.fixmeCount}</td>
        </tr>
      `;
    })
    .join("\n");
}

export function renderDashboardHtml(data: DashboardData): string {
  const topRecommendation = data.derived.recommendations[0];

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
              <p><strong>Top focus:</strong> ${escapeHtml(topRecommendation.repoName)}</p>
              <p class="muted"><strong>Momentum:</strong> ${escapeHtml(topRecommendation.momentum)}</p>
              <p class="muted">${escapeHtml(topRecommendation.summary)}</p>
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
              <th>Score</th>
              <th>Last commit</th>
              <th>Branches</th>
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
