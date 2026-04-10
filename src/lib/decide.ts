import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join, relative } from "node:path";
import type {
  ApprovedStateSnapshot,
  ComparisonDimension,
  DecisionState,
  DecisionRepoConfig,
  DerivedStateSnapshot,
  ObservedRepo,
  ObservedStateSnapshot,
  ProjectRole,
  Recommendation,
  RepoDecisionContext
} from "../contracts/types.ts";
import { buildSuppressedEntries, computeActiveSuppressions } from "./proposal.ts";

interface DecisionVector {
  activation: number;
  value: number;
  readiness: number;
}

interface FocusComparisonResult {
  score: number;
  reasons: string[];
  dimensions: ComparisonDimension[];
}

function decisionStatePriority(state: DecisionState): number {
  switch (state) {
    case "focus-now":
      return 0;
    case "focus-later":
      return 1;
    case "ignore-for-now":
      return 2;
  }
}

function isDeadlineProposal(proposalClass: string): boolean {
  return proposalClass === "deadline" || proposalClass === "deadline-fixme";
}

function compareFocusNowCandidates(left: Recommendation, right: Recommendation): FocusComparisonResult {
  let score = 0;
  const reasons: string[] = [];
  const dimensions: ComparisonDimension[] = [];

  if (left.value >= right.value + 10) {
    score += 1;
    reasons.push(`higher value than ${right.repoName}`);
    dimensions.push("value");
  } else if (right.value >= left.value + 10) {
    score -= 1;
  }

  if (left.readiness >= right.readiness + 10) {
    score += 1;
    reasons.push(`more ready than ${right.repoName}`);
    dimensions.push("readiness");
  } else if (right.readiness >= left.readiness + 10) {
    score -= 1;
  }

  if (left.activation >= right.activation + 10) {
    score += 1;
    reasons.push(`more time-sensitive than ${right.repoName}`);
    dimensions.push("activation");
  } else if (right.activation >= left.activation + 10) {
    score -= 1;
  }

  const leftWorkflowSignals = left.evidence.items.find((item) => item.type === "workflow_signals")?.value;
  const rightWorkflowSignals = right.evidence.items.find((item) => item.type === "workflow_signals")?.value;

  if (leftWorkflowSignals && !rightWorkflowSignals) {
    score += 1;
    reasons.push(`clearer operational path than ${right.repoName}`);
    dimensions.push("execution-path");
  } else if (!leftWorkflowSignals && rightWorkflowSignals) {
    score -= 1;
  }

  const leftStructuredStatus =
    left.evidence.items.find((item) => item.type === "claude_status")?.value ??
    left.evidence.items.find((item) => item.type === "readme_status")?.value;
  const rightStructuredStatus =
    right.evidence.items.find((item) => item.type === "claude_status")?.value ??
    right.evidence.items.find((item) => item.type === "readme_status")?.value;

  if (leftStructuredStatus && !rightStructuredStatus) {
    score += 1;
    reasons.push(`better documented current intent than ${right.repoName}`);
    dimensions.push("readiness");
  } else if (!leftStructuredStatus && rightStructuredStatus) {
    score -= 1;
  }

  const leftVersionAnchor =
    left.evidence.items.find((item) => item.type === "manifest_version")?.value ??
    left.evidence.items.find((item) => item.type === "latest_tag")?.value;
  const rightVersionAnchor =
    right.evidence.items.find((item) => item.type === "manifest_version")?.value ??
    right.evidence.items.find((item) => item.type === "latest_tag")?.value;

  if (leftVersionAnchor && !rightVersionAnchor) {
    score += 1;
    reasons.push(`more anchored release context than ${right.repoName}`);
    dimensions.push("value");
  } else if (!leftVersionAnchor && rightVersionAnchor) {
    score -= 1;
  }

  if (isDeadlineProposal(left.proposalClass) && !isDeadlineProposal(right.proposalClass)) {
    score += 2;
    reasons.push(`deadline pressure outranks ${right.repoName}`);
    dimensions.push("deadline");
  } else if (!isDeadlineProposal(left.proposalClass) && isDeadlineProposal(right.proposalClass)) {
    score -= 2;
  }

  if (left.proposalClass === "blocked-actionable" && right.proposalClass !== "blocked-actionable") {
    score -= 1;
  } else if (left.proposalClass !== "blocked-actionable" && right.proposalClass === "blocked-actionable") {
    score += 1;
    reasons.push(`cleaner execution path than ${right.repoName}`);
    dimensions.push("execution-path");
  }

  return { score, reasons, dimensions };
}

function computeConfidenceLevel(
  repo: ObservedRepo,
  context: RepoDecisionContext
): "high" | "medium" | "low" {
  let signals = 0;

  if (context.manualPriority !== undefined) signals += 2;
  if (context.strategicValue !== undefined) signals += 2;
  if (context.nextTaskKnown) signals += 2;
  if (context.deadline) signals += 2;
  if (repo.claudeStatus || repo.readmeStatus) signals += 2;
  if (repo.claudeSummary || repo.readmeSummary) signals += 1;
  if (repo.workflowSignals.length > 0) signals += 1;
  if (repo.todoCount > 0 || repo.fixmeCount > 0) signals += 1;
  if (repo.isDirty) signals += 1;
  if (repo.lastCommitAt) signals += 1;
  if (repo.projectType !== "unknown") signals += 1;

  if (signals >= 7) return "high";
  if (signals >= 3) return "medium";
  return "low";
}

function createProposalId(repoId: string, key: string): string {
  return createHash("sha1").update(`${repoId}:${key}`).digest("hex").slice(0, 12);
}

function daysSince(isoDate: string | null, now: Date): number | null {
  if (!isoDate) {
    return null;
  }

  const timestamp = new Date(isoDate).getTime();
  return Math.floor((now.getTime() - timestamp) / (1000 * 60 * 60 * 24));
}

function daysUntil(isoDate: string | undefined, now: Date): number | null {
  if (!isoDate) {
    return null;
  }

  const timestamp = new Date(isoDate).getTime();
  if (Number.isNaN(timestamp)) {
    return null;
  }

  return Math.ceil((timestamp - now.getTime()) / (1000 * 60 * 60 * 24));
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function classifyStaleness(recencyDays: number | null): "unknown" | "fresh" | "aging" | "stale" {
  if (recencyDays === null) {
    return "unknown";
  }

  if (recencyDays <= 7) {
    return "fresh";
  }

  if (recencyDays <= 30) {
    return "aging";
  }

  return "stale";
}

function classifyBranchDrift(branchCount: number): "none" | "moderate" | "high" {
  if (branchCount <= 1) {
    return "none";
  }

  if (branchCount <= 3) {
    return "moderate";
  }

  return "high";
}

function classifyActivityTrend(repo: ObservedRepo): "surging" | "steady" | "quiet" {
  const { last7d, last30d, last90d } = repo.commitActivity;

  if (last7d === 0 && last30d === 0 && last90d === 0) {
    return "quiet";
  }

  if (last7d >= 5 || (last30d > 0 && last7d >= last30d / 2)) {
    return "surging";
  }

  if (last30d > 0 || last90d > 0) {
    return "steady";
  }

  return "quiet";
}

function hasOperationalSignals(repo: ObservedRepo): boolean {
  return repo.workflowSignals.length > 0 || repo.workflowCount > 0;
}

function hasStructuredContext(repo: ObservedRepo): boolean {
  return Boolean(
    repo.claudeStatus ||
      repo.claudeSummary ||
      repo.readmeStatus ||
      repo.readmeSummary ||
      repo.readmeHeadings.length > 0
  );
}

function isLowObservedContext(repo: ObservedRepo): boolean {
  return (
    classifyActivityTrend(repo) === "quiet" &&
    !hasStructuredContext(repo) &&
    !repo.isDirty &&
    repo.todoCount === 0 &&
    repo.fixmeCount === 0
  );
}

function roleValue(role: ProjectRole | undefined): number {
  switch (role) {
    case "bet":
      return 8;
    case "cash-cow":
      return 6;
    case "maintenance":
      return 3;
    case "archive":
      return -12;
    default:
      return 0;
  }
}

function isFocusHeld(context: RepoDecisionContext, now: Date): boolean {
  const holdDays = daysUntil(context.doNotFocusBefore, now);
  return holdDays !== null && holdDays > 0;
}

function hasVisibleLocalNextStep(repo: ObservedRepo): boolean {
  return repo.isDirty || repo.todoCount > 0 || repo.fixmeCount > 0;
}

function hasActionableNextStep(repo: ObservedRepo, context: RepoDecisionContext): boolean {
  return context.nextTaskKnown === true || hasVisibleLocalNextStep(repo);
}

function readDecisionContext(
  config: DecisionRepoConfig,
  repo: ObservedRepo,
  uniqueRepoName: boolean,
  uniqueRepoRoot: boolean
): RepoDecisionContext {
  if (config.decision.repos[repo.id]) {
    return config.decision.repos[repo.id];
  }

  if (config.decision.repos[`id:${repo.id}`]) {
    return config.decision.repos[`id:${repo.id}`];
  }

  if (uniqueRepoRoot && config.decision.repos[repo.root]) {
    return config.decision.repos[repo.root];
  }

  if (uniqueRepoName && config.decision.repos[repo.name]) {
    return config.decision.repos[repo.name];
  }

  return {};
}

function computeActivation(repo: ObservedRepo, context: RepoDecisionContext, now: Date): number {
  if (isFocusHeld(context, now)) {
    return 0;
  }

  const recencyDays = daysSince(repo.lastCommitAt, now);
  const staleness = classifyStaleness(recencyDays);
  const deadlineDays = daysUntil(context.deadline, now);
  const activityTrend = classifyActivityTrend(repo);

  let score = 0;

  if (deadlineDays !== null) {
    score += deadlineDays <= 0 ? 30 : deadlineDays <= 3 ? 24 : deadlineDays <= 7 ? 16 : 8;
  }

  if (repo.isDirty) {
    score += 16;
  }

  if (repo.fixmeCount > 0) {
    score += repo.fixmeCount * 9;
  }

  if (repo.todoCount > 0) {
    score += repo.todoCount * 5;
  }

  if (staleness === "fresh") {
    score += 10;
  } else if (staleness === "aging") {
    score += 6;
  } else if (staleness === "stale" && (context.strategicValue ?? 0) >= 4) {
    score += 8;
  }

  if (activityTrend === "surging") {
    score += 10;
  } else if (activityTrend === "steady") {
    score += 4;
  }

  return clamp(score, 0, 100);
}

function computeValue(repo: ObservedRepo, context: RepoDecisionContext): number {
  let score = 10;

  score += (context.manualPriority ?? 0) * 7;
  score += (context.strategicValue ?? 0) * 8;
  score += (context.expectedUpside ?? 0) * 6;
  score += (context.riskIfIgnored ?? 0) * 7;
  score += roleValue(context.projectRole);

  if (repo.hasClaude) {
    score += 2;
  }

  if (repo.projectType !== "unknown") {
    score += 1;
  }

  if (repo.dependencies.length >= 5) {
    score += 3;
  } else if (repo.dependencies.length >= 2) {
    score += 1;
  }

  if (hasOperationalSignals(repo)) {
    score += 2;
  }

  if (hasStructuredContext(repo)) {
    score += 2;
  }

  if (repo.readmeStatus) {
    score += 1;
  }

  return clamp(score, 0, 100);
}

function computeReadiness(repo: ObservedRepo, context: RepoDecisionContext, now: Date): number {
  if (isFocusHeld(context, now)) {
    return 0;
  }

  const branchDrift = classifyBranchDrift(repo.branchCount);
  const recencyDays = daysSince(repo.lastCommitAt, now);
  const activityTrend = classifyActivityTrend(repo);

  let score = 50;

  if (context.blocked) {
    score -= hasActionableNextStep(repo, context) ? 10 : 30;
  }

  if (repo.isDirty) {
    score += 10;
  }

  if (repo.todoCount > 0 || repo.fixmeCount > 0) {
    score += 8;
  }

  if (context.nextTaskKnown) {
    score += 12;
  }

  if (repo.claudeSummary || repo.readmeSummary) {
    score += 4;
  }

  if (repo.claudeStatus || repo.readmeStatus) {
    score += 4;
  }

  if (repo.workflowSignals.includes("ci")) {
    score += 4;
  }

  if (activityTrend === "surging") {
    score += 4;
  } else if (activityTrend === "quiet" && !hasStructuredContext(repo)) {
    score -= 8;
  }

  if (context.resumeCost !== undefined) {
    score -= context.resumeCost * 6;
  }

  if (branchDrift === "moderate") {
    score -= 8;
  } else if (branchDrift === "high") {
    score -= 18;
  }

  if (recencyDays !== null && recencyDays > 60) {
    score -= 14;
  }

  return clamp(score, 0, 100);
}

function computeDecisionVector(
  repo: ObservedRepo,
  context: RepoDecisionContext,
  now: Date
): DecisionVector {
  return {
    activation: computeActivation(repo, context, now),
    value: computeValue(repo, context),
    readiness: computeReadiness(repo, context, now)
  };
}

function classifyDecisionState(
  repo: ObservedRepo,
  context: RepoDecisionContext,
  vector: DecisionVector,
  now: Date
): DecisionState {
  if (context.projectRole === "archive") {
    return "ignore-for-now";
  }

  if (isFocusHeld(context, now)) {
    return "focus-later";
  }

  if (context.blocked && !hasActionableNextStep(repo, context)) {
    return "focus-later";
  }

  if (isLowObservedContext(repo) && context.manualPriority === undefined && context.strategicValue === undefined) {
    return "focus-later";
  }

  if (vector.value <= 5 && vector.activation <= 5 && vector.readiness <= 20) {
    return "ignore-for-now";
  }

  return "focus-now";
}

function computeScore(
  vector: DecisionVector,
  decisionState: DecisionState,
  context: RepoDecisionContext,
  now: Date
): number {
  if (decisionState !== "focus-now" || isFocusHeld(context, now)) {
    return 0;
  }

  return Math.round(vector.activation * 0.4 + vector.value * 0.35 + vector.readiness * 0.25);
}

function classifyMomentum(
  repo: ObservedRepo,
  context: RepoDecisionContext,
  vector: DecisionVector,
  decisionState: DecisionState,
  now: Date
): "active" | "warming" | "cold" {
  if (decisionState !== "focus-now" || isFocusHeld(context, now)) {
    return "cold";
  }

  const recencyDays = daysSince(repo.lastCommitAt, now);

  if (repo.isDirty || vector.activation >= 60 || (recencyDays !== null && recencyDays <= 7)) {
    return "active";
  }

  if (vector.value >= 45 || vector.readiness >= 45 || repo.todoCount > 0 || repo.fixmeCount > 0) {
    return "warming";
  }

  return "cold";
}

function createWhyNow(
  repo: ObservedRepo,
  context: RepoDecisionContext,
  vector: DecisionVector,
  decisionState: DecisionState,
  now: Date
): string[] {
  const reasons: string[] = [];
  const deadlineDays = daysUntil(context.deadline, now);
  const staleness = classifyStaleness(daysSince(repo.lastCommitAt, now));
  const activityTrend = classifyActivityTrend(repo);

  if (decisionState === "focus-now") {
    reasons.push("eligible for immediate focus");
  } else if (decisionState === "focus-later") {
    reasons.push("worth revisiting, but not the top focus yet");
  } else {
    reasons.push("currently outside the active focus set");
  }

  if (deadlineDays !== null) {
    reasons.push(
      deadlineDays <= 0
        ? "deadline pressure is immediate"
        : `deadline window closes in ${deadlineDays} day${deadlineDays === 1 ? "" : "s"}`
    );
  }

  if (repo.isDirty) {
    reasons.push("there is already in-flight work to land");
  }

  if (context.strategicValue !== undefined && context.strategicValue >= 4) {
    reasons.push("strategic value is explicitly high");
  }

  if (context.expectedUpside !== undefined && context.expectedUpside >= 4) {
    reasons.push("expected upside for the next hour is high");
  }

  if (context.riskIfIgnored !== undefined && context.riskIfIgnored >= 4) {
    reasons.push("ignoring this repo carries visible downside");
  }

  if (context.nextTaskKnown || hasVisibleLocalNextStep(repo)) {
    reasons.push("a concrete next step is already visible");
  }

  if (repo.fixmeCount > 0) {
    reasons.push(`there ${repo.fixmeCount === 1 ? "is" : "are"} ${repo.fixmeCount} FIXME marker${repo.fixmeCount === 1 ? "" : "s"}`);
  }

  if (repo.todoCount > 0) {
    reasons.push(`there ${repo.todoCount === 1 ? "is" : "are"} ${repo.todoCount} TODO marker${repo.todoCount === 1 ? "" : "s"}`);
  }

  if (staleness === "stale" && vector.value >= 50) {
    reasons.push("the repo is stale, but too valuable to leave cold");
  }

  if (activityTrend === "surging") {
    reasons.push("recent activity suggests momentum is worth preserving");
  }

  if (repo.workflowSignals.includes("ci")) {
    reasons.push("automation signals make the execution path clearer");
  }

  if (repo.readmeStatus) {
    reasons.push(`README status says ${repo.readmeStatus}`);
  }

  return reasons;
}

function createWhyNotNow(
  repo: ObservedRepo,
  context: RepoDecisionContext,
  vector: DecisionVector,
  now: Date
): string[] {
  const reasons: string[] = [];
  const branchDrift = classifyBranchDrift(repo.branchCount);
  const lowObservedContext = isLowObservedContext(repo);

  if (context.projectRole === "archive") {
    reasons.push("the repo is explicitly marked as archive");
  }

  if (isFocusHeld(context, now)) {
    reasons.push("a focus hold is still active");
  }

  if (context.blocked && !hasActionableNextStep(repo, context)) {
    reasons.push("the repo is blocked and no local next step is visible");
  } else if (context.blocked) {
    reasons.push("the repo is blocked by an external dependency");
  }

  if (context.resumeCost !== undefined && context.resumeCost >= 4) {
    reasons.push("resume cost is high");
  }

  if (branchDrift === "high") {
    reasons.push("branch drift raises the cost of resuming");
  }

  if (vector.readiness < 35 || lowObservedContext) {
    reasons.push("readiness is too low for the next hour");
  }

  if (vector.value <= 5 && vector.activation <= 5) {
    reasons.push("current leverage is too low to compete for focus");
  }

  if (lowObservedContext) {
    reasons.push("the repo is too quiet and underspecified to trust as the next focus");
  }

  return reasons;
}

function createSummary(
  repo: ObservedRepo,
  context: RepoDecisionContext,
  vector: DecisionVector,
  decisionState: DecisionState,
  whyNow: string[],
  whyNotNow: string[],
  now: Date
): string {
  const parts: string[] = [];

  parts.push(`activation ${vector.activation}`);
  parts.push(`value ${vector.value}`);
  parts.push(`readiness ${vector.readiness}`);
  parts.push(`decision ${decisionState}`);
  parts.push(`why now: ${whyNow[0] ?? "none"}`);

  if (whyNotNow.length > 0) {
    parts.push(`why not now: ${whyNotNow[0]}`);
  }

  return parts.join(" + ");
}

function createProposalTitle(
  repo: ObservedRepo,
  context: RepoDecisionContext,
  vector: DecisionVector,
  decisionState: DecisionState,
  now: Date
): string {
  if (decisionState === "ignore-for-now") {
    return "Leave this repo parked unless its role or context changes";
  }

  if (isFocusHeld(context, now)) {
    return "Do not focus here yet; wait for the hold window to expire";
  }

  const deadlineDays = daysUntil(context.deadline, now);
  const staleness = classifyStaleness(daysSince(repo.lastCommitAt, now));
  const branchDrift = classifyBranchDrift(repo.branchCount);
  const activityTrend = classifyActivityTrend(repo);
  const typeLabel = repo.projectType === "unknown" ? "repo" : `${repo.projectType} repo`;

  if (context.blocked && deadlineDays !== null && deadlineDays <= 7) {
    return "Unblock the deadline path before this repo slips";
  }

  if (context.blocked && hasActionableNextStep(repo, context)) {
    return "Work the next local step while the external block is still unresolved";
  }

  if (context.blocked) {
    return "Clear the blocking dependency before investing another hour here";
  }

  if (deadlineDays !== null && deadlineDays <= 3 && repo.fixmeCount > 0) {
    return "Resolve the deadline-critical FIXME before it becomes the miss";
  }

  if (deadlineDays !== null && deadlineDays <= 3) {
    return "Take the smallest task that protects the near-term deadline";
  }

  if (repo.isDirty && vector.readiness >= 50) {
    return "Turn the in-flight work into a clean checkpoint you can build on";
  }

  if (activityTrend === "surging" && repo.workflowSignals.includes("ci")) {
    return "Preserve the current momentum while the repo still has a clear execution path";
  }

  if (staleness === "stale" && vector.value >= 50) {
    return "Re-open this high-value repo with one concrete restart task";
  }

  if (branchDrift === "high" && vector.readiness < 45) {
    return "Collapse branch drift before this repo becomes expensive to resume";
  }

  if (repo.fixmeCount > 0) {
    return "Resolve the highest-signal FIXME before it compounds";
  }

  if (repo.todoCount > 0 && context.strategicValue && context.strategicValue >= 4) {
    return "Pull the highest-value TODO into the next focused session";
  }

  if (repo.todoCount > 0) {
    return "Convert the clearest TODO into an explicit next task";
  }

  if (staleness === "stale") {
    return `Re-open the ${typeLabel} with a concrete restart task`;
  }

  if (vector.readiness < 35) {
    return "Reduce friction here before treating it as the next focus";
  }

  return "Define the next concrete task with the best hour-for-hour payoff";
}

function createProposalKey(
  repo: ObservedRepo,
  context: RepoDecisionContext,
  vector: DecisionVector,
  decisionState: DecisionState,
  now: Date
): string {
  if (decisionState === "ignore-for-now") {
    return "ignore-for-now";
  }

  if (isFocusHeld(context, now)) {
    return "focus-hold";
  }

  const deadlineDays = daysUntil(context.deadline, now);
  const staleness = classifyStaleness(daysSince(repo.lastCommitAt, now));
  const branchDrift = classifyBranchDrift(repo.branchCount);
  const activityTrend = classifyActivityTrend(repo);

  if (context.blocked && deadlineDays !== null && deadlineDays <= 7) {
    return "blocked-deadline";
  }

  if (context.blocked && hasActionableNextStep(repo, context)) {
    return "blocked-actionable";
  }

  if (context.blocked) {
    return "blocked";
  }

  if (deadlineDays !== null && deadlineDays <= 3 && repo.fixmeCount > 0) {
    return "deadline-fixme";
  }

  if (deadlineDays !== null && deadlineDays <= 3) {
    return "deadline";
  }

  if (repo.isDirty && vector.readiness >= 50) {
    return "checkpoint";
  }

  if (activityTrend === "surging" && repo.workflowSignals.includes("ci")) {
    return "momentum-path";
  }

  if (staleness === "stale" && vector.value >= 50) {
    return "stale-high-value";
  }

  if (branchDrift === "high" && vector.readiness < 45) {
    return "high-drift";
  }

  if (repo.fixmeCount > 0) {
    return "fixme";
  }

  if (repo.todoCount > 0 && context.strategicValue && context.strategicValue >= 4) {
    return "strategic-todo";
  }

  if (repo.todoCount > 0) {
    return "todo";
  }

  if (staleness === "stale") {
    return "restart";
  }

  if (vector.readiness < 35) {
    return "reduce-friction";
  }

  return "define-next-task";
}

function createEvidenceItems(
  repo: ObservedRepo,
  context: RepoDecisionContext,
  vector: DecisionVector,
  decisionState: DecisionState,
  momentum: Recommendation["momentum"],
  now: Date
): Recommendation["evidence"]["items"] {
  const staleness = classifyStaleness(daysSince(repo.lastCommitAt, now));
  const branchDrift = classifyBranchDrift(repo.branchCount);
  const items: Recommendation["evidence"]["items"] = [
    {
      type: "decision_state",
      source: "derived.recommendations.decisionState",
      value: decisionState,
      confidence: 0.98
    },
    {
      type: "activation",
      source: "derived.recommendations.activation",
      value: String(vector.activation),
      confidence: 0.95
    },
    {
      type: "value",
      source: "derived.recommendations.value",
      value: String(vector.value),
      confidence: 0.95
    },
    {
      type: "readiness",
      source: "derived.recommendations.readiness",
      value: String(vector.readiness),
      confidence: 0.95
    },
    {
      type: "momentum",
      source: "derived.recommendations.momentum",
      value: momentum,
      confidence: 0.9
    }
  ];

  if (context.manualPriority !== undefined) {
    items.push({
      type: "manual_priority",
      source: "config.decision.repos.manualPriority",
      value: String(context.manualPriority),
      confidence: 1
    });
  }

  if (context.strategicValue !== undefined) {
    items.push({
      type: "strategic_value",
      source: "config.decision.repos.strategicValue",
      value: String(context.strategicValue),
      confidence: 1
    });
  }

  if (context.expectedUpside !== undefined) {
    items.push({
      type: "expected_upside",
      source: "config.decision.repos.expectedUpside",
      value: String(context.expectedUpside),
      confidence: 1
    });
  }

  if (context.riskIfIgnored !== undefined) {
    items.push({
      type: "risk_if_ignored",
      source: "config.decision.repos.riskIfIgnored",
      value: String(context.riskIfIgnored),
      confidence: 1
    });
  }

  if (context.resumeCost !== undefined) {
    items.push({
      type: "resume_cost",
      source: "config.decision.repos.resumeCost",
      value: String(context.resumeCost),
      confidence: 1
    });
  }

  if (context.nextTaskKnown !== undefined) {
    items.push({
      type: "next_task_known",
      source: "config.decision.repos.nextTaskKnown",
      value: String(context.nextTaskKnown),
      confidence: 1
    });
  }

  if (context.deadline) {
    items.push({
      type: "deadline",
      source: "config.decision.repos.deadline",
      value: context.deadline,
      confidence: 1
    });
  }

  if (context.blocked) {
    items.push({
      type: "blocked",
      source: "config.decision.repos.blocked",
      value: "true",
      confidence: 1
    });
  }

  if (context.projectRole) {
    items.push({
      type: "project_role",
      source: "config.decision.repos.projectRole",
      value: context.projectRole,
      confidence: 1
    });
  }

  if (repo.isDirty) {
    items.push({
      type: "working_tree",
      source: "observed.repos.isDirty",
      value: "dirty",
      confidence: 1
    });
  }

  if (repo.fixmeCount > 0) {
    items.push({
      type: "fixme_count",
      source: "observed.repos.fixmeCount",
      value: String(repo.fixmeCount),
      confidence: 1
    });
  }

  if (repo.todoCount > 0) {
    items.push({
      type: "todo_count",
      source: "observed.repos.todoCount",
      value: String(repo.todoCount),
      confidence: 1
    });
  }

  items.push({
    type: "last_commit",
    source: "observed.repos.lastCommitAt",
    value: repo.lastCommitAt ?? "none",
    confidence: 1
  });

  if (staleness !== "unknown") {
    items.push({
      type: "staleness",
      source: "derived.recommendations.staleness",
      value: staleness,
      confidence: 0.9
    });
  }

  if (branchDrift !== "none") {
    items.push({
      type: "branch_drift",
      source: "derived.recommendations.branchDrift",
      value: branchDrift,
      confidence: 0.9
    });
  }

  if (repo.projectType !== "unknown") {
    items.push({
      type: "project_type",
      source: "observed.repos.projectType",
      value: repo.projectType,
      confidence: 0.95
    });
  }

  if (repo.primaryLanguage !== "unknown") {
    items.push({
      type: "primary_language",
      source: "observed.repos.primaryLanguage",
      value: repo.primaryLanguage,
      confidence: 0.95
    });
  }

  if (repo.commitActivity.last30d > 0 || repo.commitActivity.last90d > 0) {
    items.push({
      type: "commit_activity",
      source: "observed.repos.commitActivity",
      value: `${repo.commitActivity.last7d}/${repo.commitActivity.last30d}/${repo.commitActivity.last90d}`,
      confidence: 0.9
    });
  }

  if (repo.workflowSignals.length > 0) {
    items.push({
      type: "workflow_signals",
      source: "observed.repos.workflowSignals",
      value: repo.workflowSignals.join(","),
      confidence: 0.9
    });
  }

  if (repo.readmeStatus) {
    items.push({
      type: "readme_status",
      source: "observed.repos.readmeStatus",
      value: repo.readmeStatus,
      confidence: 0.85
    });
  }

  if (repo.claudeStatus) {
    items.push({
      type: "claude_status",
      source: "observed.repos.claudeStatus",
      value: repo.claudeStatus,
      confidence: 0.9
    });
  }

  if (repo.manifestVersion) {
    items.push({
      type: "manifest_version",
      source: "observed.repos.manifestVersion",
      value: repo.manifestVersion,
      confidence: 0.9
    });
  }

  if (repo.latestTag) {
    items.push({
      type: "latest_tag",
      source: "observed.repos.latestTag",
      value: repo.latestTag,
      confidence: 0.9
    });
  }

  if (context.doNotFocusBefore) {
    const holdDays = daysUntil(context.doNotFocusBefore, now);
    items.push({
      type: "focus_hold",
      source: "config.decision.repos.doNotFocusBefore",
      value: holdDays !== null && holdDays > 0 ? `hold ${holdDays}d` : "expired",
      confidence: 1
    });
  }

  return items;
}

function createRecommendation(
  repo: ObservedRepo,
  config: DecisionRepoConfig,
  now: Date,
  uniqueRepoName: boolean,
  uniqueRepoRoot: boolean
): Recommendation {
  const context = readDecisionContext(config, repo, uniqueRepoName, uniqueRepoRoot);
  const vector = computeDecisionVector(repo, context, now);
  const decisionState = classifyDecisionState(repo, context, vector, now);
  const momentum = classifyMomentum(repo, context, vector, decisionState, now);
  const whyNow = createWhyNow(repo, context, vector, decisionState, now);
  const whyNotNow = createWhyNotNow(repo, context, vector, now);
  const summary = createSummary(repo, context, vector, decisionState, whyNow, whyNotNow, now);
  const proposalKey = createProposalKey(repo, context, vector, decisionState, now);
  const proposalTitle = createProposalTitle(repo, context, vector, decisionState, now);

  return {
    repoId: repo.id,
    repoName: repo.name,
    decisionState,
    proposalClass: proposalKey,
    comparisonWins: 0,
    beatsOn: [],
    losesOn: [],
    beats: [],
    losesTo: [],
    score: computeScore(vector, decisionState, context, now),
    activation: vector.activation,
    value: vector.value,
    readiness: vector.readiness,
    momentum,
    whyNow,
    whyNotNow,
    summary,
    proposalId: createProposalId(repo.id, proposalKey),
    proposalTitle,
    confidenceLevel: computeConfidenceLevel(repo, context),
    evidence: {
      summary,
      items: createEvidenceItems(repo, context, vector, decisionState, momentum, now)
    }
  };
}

export async function readObservedState(
  decisionRepoDir: string,
  config: DecisionRepoConfig
): Promise<ObservedStateSnapshot> {
  const filePath = join(decisionRepoDir, config.paths.observedCurrent);
  let raw: string;
  try {
    raw = await readFile(filePath, "utf8");
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code ?? "UNKNOWN";
    throw new Error(
      `Cannot read observed state (${code}): ${filePath}. Run \`abel-ferreira scan\` first.`
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(
      `Observed state file contains invalid JSON: ${filePath}. Delete it and run \`abel-ferreira scan\` to regenerate.`
    );
  }
  if (!parsed || typeof parsed !== "object" || !Array.isArray((parsed as ObservedStateSnapshot).repos)) {
    throw new Error(
      `Observed state file is missing required "repos" array: ${filePath}. Run \`abel-ferreira scan\` to regenerate.`
    );
  }
  return parsed as ObservedStateSnapshot;
}

/**
 * Adjusts recommendation scores based on inter-repo dependencies declared in config.
 *
 * Two effects:
 * - Downstream penalty: if B.dependsOn includes A and A is not ready, B's readiness drops.
 * - Upstream boost: if A is depended on by high-value repos, A's value gets a small lift
 *   so clearing blockers on A surfaces naturally in the ranking.
 */
function applyDependencyAdjustments(
  recommendations: Recommendation[],
  config: DecisionRepoConfig,
  observed: ObservedStateSnapshot
): Recommendation[] {
  const repoContexts = config.decision?.repos ?? {};

  // Build a lookup of repoName → recommendation for fast access
  const byName = new Map(recommendations.map((r) => [r.repoName, r]));

  // Resolve config key to a recommendation — config keys can be repo names or ids
  function resolve(key: string): Recommendation | undefined {
    return byName.get(key) ?? recommendations.find((r) => r.repoId === key);
  }

  // Collect dependency edges: { downstream, upstream } by resolved recommendation
  type Edge = { downstream: Recommendation; upstream: Recommendation };
  const edges: Edge[] = [];

  for (const [configKey, context] of Object.entries(repoContexts)) {
    if (!context.dependsOn?.length) continue;
    const downstream = resolve(configKey);
    if (!downstream) continue;
    for (const depKey of context.dependsOn) {
      const upstream = resolve(depKey);
      if (!upstream) {
        process.stderr.write(
          `[abel-ferreira] Warning: ${configKey}.dependsOn["${depKey}"] does not match any known repo name or id — dependency ignored.\n`
        );
        continue;
      }
      if (upstream.repoId !== downstream.repoId) {
        edges.push({ downstream, upstream });
      }
    }
  }

  if (edges.length === 0) return recommendations;

  // Mutable copies keyed by repoId
  const adjusted = new Map(recommendations.map((r) => [r.repoId, { ...r }]));

  // Downstream penalty: B depends on A; if A has low readiness or is blocked, penalize B
  const DEP_READINESS_THRESHOLD = 60;
  const DEP_READINESS_PENALTY = 15;

  for (const { downstream, upstream } of edges) {
    const upstreamRec = adjusted.get(upstream.repoId)!;
    const downstreamRec = adjusted.get(downstream.repoId)!;

    const upstreamContext = repoContexts[upstream.repoName] ?? repoContexts[upstream.repoId];
    const isUpstreamNotReady =
      upstreamRec.readiness <= DEP_READINESS_THRESHOLD || upstreamContext?.blocked === true;

    if (isUpstreamNotReady && !downstreamRec.suppressionStatus?.isSuppressed) {
      const newReadiness = Math.max(0, downstreamRec.readiness - DEP_READINESS_PENALTY);
      const newScore = Math.round(
        downstreamRec.activation * 0.4 + downstreamRec.value * 0.35 + newReadiness * 0.25
      );
      adjusted.set(downstream.repoId, {
        ...downstreamRec,
        readiness: newReadiness,
        score: newScore,
        whyNotNow: [
          ...downstreamRec.whyNotNow,
          `depends on ${upstream.repoName}, which is not yet ready`
        ]
      });
    }
  }

  // Upstream boost: A is depended on by high-value repos — surfacing A helps them
  const DEP_VALUE_THRESHOLD = 50;
  const DEP_VALUE_BOOST_PER_DEPENDENT = 5;

  const upstreamDependents = new Map<string, string[]>();
  for (const { downstream, upstream } of edges) {
    const downstreamRec = adjusted.get(downstream.repoId)!;
    if (downstreamRec.value >= DEP_VALUE_THRESHOLD) {
      const list = upstreamDependents.get(upstream.repoId) ?? [];
      list.push(downstream.repoName);
      upstreamDependents.set(upstream.repoId, list);
    }
  }

  for (const [upstreamId, dependentNames] of upstreamDependents) {
    const upstreamRec = adjusted.get(upstreamId)!;
    if (upstreamRec.suppressionStatus?.isSuppressed) continue;
    const boost = Math.min(dependentNames.length * DEP_VALUE_BOOST_PER_DEPENDENT, 20);
    const newValue = Math.min(100, upstreamRec.value + boost);
    const newScore = Math.round(
      upstreamRec.activation * 0.4 + newValue * 0.35 + upstreamRec.readiness * 0.25
    );
    const enablesNote = `unblocking this enables: ${dependentNames.join(", ")}`;
    adjusted.set(upstreamId, {
      ...upstreamRec,
      value: newValue,
      score: newScore,
      whyNow: [...upstreamRec.whyNow, enablesNote],
      evidence: {
        ...upstreamRec.evidence,
        items: [
          ...upstreamRec.evidence.items,
          {
            type: "dep_boost",
            source: "config.decision.repos.dependsOn",
            value: `enables: ${dependentNames.join(", ")}`,
            confidence: 0.85
          }
        ]
      }
    });
  }

  // Restore order to match original
  return recommendations.map((r) => adjusted.get(r.repoId)!);
}

export function createDerivedState(
  observed: ObservedStateSnapshot,
  config: DecisionRepoConfig,
  approved?: ApprovedStateSnapshot
): DerivedStateSnapshot {
  const now = new Date();
  const activeSuppressions = approved
    ? computeActiveSuppressions(approved, now)
    : new Map<string, import("../contracts/types.ts").ApprovedProposalRecord>();
  const repoNameCounts = observed.repos.reduce<Record<string, number>>((counts, repo) => {
    counts[repo.name] = (counts[repo.name] ?? 0) + 1;
    return counts;
  }, {});
  const repoRootCounts = observed.repos.reduce<Record<string, number>>((counts, repo) => {
    counts[repo.root] = (counts[repo.root] ?? 0) + 1;
    return counts;
  }, {});
  const baseRecommendations = observed.repos
    .map((repo) => {
      const rec = createRecommendation(
        repo,
        config,
        now,
        repoNameCounts[repo.name] === 1,
        repoRootCounts[repo.root] === 1
      );

      const suppressionKey = `${repo.id}:${rec.proposalClass}`;
      const activeRecord = activeSuppressions.get(suppressionKey);

      if (!activeRecord) {
        return rec;
      }

      return {
        ...rec,
        decisionState: "focus-later" as DecisionState,
        score: 0,
        suppressionStatus: {
          isSuppressed: true,
          reason: activeRecord.state,
          activeProposalId: activeRecord.proposalId,
          expiresAt: activeRecord.expiresAt
        }
      };
    });

  const adjustedRecommendations = applyDependencyAdjustments(baseRecommendations, config, observed);

  const recommendations = adjustedRecommendations
    .map((candidate) => {
      if (candidate.decisionState !== "focus-now") {
        return candidate;
      }

      const beats: string[] = [];
      const losesTo: string[] = [];
      const beatsOn = new Set<ComparisonDimension>();
      const losesOn = new Set<ComparisonDimension>();
      const comparisonWins = baseRecommendations.reduce((wins, other) => {
        if (candidate.repoId === other.repoId || other.decisionState !== "focus-now") {
          return wins;
        }

        const result = compareFocusNowCandidates(candidate, other);

        if (result.score > 0) {
          beats.push(...result.reasons);
          for (const dimension of result.dimensions) {
            beatsOn.add(dimension);
          }
          return wins + 1;
        }

        if (result.score < 0) {
          losesTo.push(`loses on balance to ${other.repoName}`);
          const reverseResult = compareFocusNowCandidates(other, candidate);
          for (const dimension of reverseResult.dimensions) {
            losesOn.add(dimension);
          }
        }

        return wins;
      }, 0);

      return {
        ...candidate,
        comparisonWins,
        beatsOn: Array.from(beatsOn),
        losesOn: Array.from(losesOn),
        beats,
        losesTo,
        whyNow:
          comparisonWins > 0
            ? [
                ...candidate.whyNow,
                `it beats ${comparisonWins} other focus-now candidate${comparisonWins === 1 ? "" : "s"} on balance`,
                ...beats
              ]
            : candidate.whyNow
        ,
        whyNotNow: losesTo.length > 0 ? [...candidate.whyNotNow, ...losesTo] : candidate.whyNotNow
      };
    })
    .sort(
      (left, right) =>
        decisionStatePriority(left.decisionState) - decisionStatePriority(right.decisionState) ||
        right.comparisonWins - left.comparisonWins ||
        right.score - left.score ||
        right.activation - left.activation ||
        right.value - left.value ||
        right.readiness - left.readiness ||
        left.repoName.localeCompare(right.repoName)
    );

  const topRecommendation = recommendations[0] ?? null;
  const topFocusContext =
    topRecommendation
      ? {
          repoId: topRecommendation.repoId,
          repoName: topRecommendation.repoName,
          whyNow: topRecommendation.whyNow,
          whyNotNext: recommendations
            .filter((recommendation) => recommendation.repoId !== topRecommendation.repoId)
            .slice(0, 2)
            .map((recommendation) => ({
              repoId: recommendation.repoId,
              repoName: recommendation.repoName,
              decisionState: recommendation.decisionState,
              summary:
                recommendation.losesTo[0] ??
                recommendation.whyNotNow[0] ??
                recommendation.whyNow[0] ??
                "lower current priority"
            }))
        }
      : null;

  return {
    version: 1,
    generatedAt: now.toISOString(),
    recommendationCount: recommendations.length,
    recommendations,
    topFocusContext,
    suppressedProposals: buildSuppressedEntries(activeSuppressions)
  };
}

export async function persistDerivedState(
  decisionRepoDir: string,
  config: DecisionRepoConfig,
  snapshot: DerivedStateSnapshot
): Promise<string> {
  const timestamp = snapshot.generatedAt.replaceAll(":", "-");
  const currentPath = join(decisionRepoDir, config.paths.derivedCurrent);
  const snapshotPath = join(
    decisionRepoDir,
    config.paths.snapshotsDir,
    "derived",
    `${timestamp}.json`
  );

  const payload = JSON.stringify(snapshot, null, 2) + "\n";

  await writeFile(currentPath, payload, "utf8");
  await writeFile(snapshotPath, payload, "utf8");

  return relative(decisionRepoDir, snapshotPath);
}
