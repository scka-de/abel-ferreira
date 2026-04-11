export const COMMANDS = ["init", "scan", "decide", "approve", "build", "task", "save", "publish", "status"] as const;

export type CommandName = (typeof COMMANDS)[number];

export interface CommandContext {
  cwd: string;
  args: string[];
}

export interface CommandResult {
  ok: boolean;
  summary: string;
  nextStep?: string;
}

export interface CommandDefinition {
  name: CommandName;
  description: string;
  run(context: CommandContext): Promise<CommandResult>;
}

export interface HooksConfig {
  /** Shell command to run after a proposal is accepted. Supports template variables:
   * {repoName}, {repoPath}, {title}, {proposalClass}, {whyNow} */
  onApprove?: string;
}

export interface DecisionRepoConfig {
  version: 1;
  scan: {
    roots: string[];
  };
  decision: {
    repos: Record<string, RepoDecisionContext>;
  };
  hooks?: HooksConfig;
  paths: {
    observedCurrent: string;
    derivedCurrent: string;
    approvedCurrent: string;
    snapshotsDir: string;
    siteDir: string;
  };
}

export type ProjectRole = "bet" | "maintenance" | "cash-cow" | "archive";

export interface RepoDecisionContext {
  manualPriority?: number;
  strategicValue?: number;
  expectedUpside?: number;
  riskIfIgnored?: number;
  resumeCost?: number;
  nextTaskKnown?: boolean;
  deadline?: string;
  blocked?: boolean;
  doNotFocusBefore?: string;
  projectRole?: ProjectRole;
  /** Repo names/ids this repo depends on. Used to adjust readiness scoring. */
  dependsOn?: string[];
}

export interface ObservedRepo {
  id: string;
  name: string;
  root: string;
  description: string | null;
  manifestVersion: string | null;
  lastCommitAt: string | null;
  commitActivity: {
    last7d: number;
    last30d: number;
    last90d: number;
  };
  latestTag: string | null;
  branchCount: number;
  isDirty: boolean;
  hasGitHubWorkflows: boolean;
  workflowCount: number;
  workflowNames: string[];
  workflowSignals: string[];
  hasReadme: boolean;
  hasClaude: boolean;
  readmeSummary: string | null;
  readmeHeadings: string[];
  readmeStatus: string | null;
  claudeSummary: string | null;
  claudeStatus: string | null;
  claudeTechStack: string[];
  dependencies: string[];
  primaryLanguage: string;
  projectType: "node" | "python" | "rust" | "go" | "unknown";
  todoCount: number;
  fixmeCount: number;
}

export interface ObservedStateSnapshot {
  version: 1;
  generatedAt: string;
  repoCount: number;
  repos: ObservedRepo[];
}

export interface ProposalEvidenceItem {
  type: string;
  source: string;
  value: string;
  confidence: number;
}

export interface ProposalEvidence {
  summary: string;
  items: ProposalEvidenceItem[];
}

export type ProposalState =
  | "suggested"
  | "accepted"
  | "completed"
  | "dismissed"
  | "postponed"
  | "outdated"
  | "refined";

export type DecisionState = "focus-now" | "focus-later" | "ignore-for-now";

export type ComparisonDimension =
  | "value"
  | "readiness"
  | "activation"
  | "deadline"
  | "execution-path";

export interface ProposalSuppressionStatus {
  isSuppressed: boolean;
  reason?: ProposalState;
  activeProposalId?: string;
  expiresAt?: string;
}

export interface Recommendation {
  repoId: string;
  repoName: string;
  decisionState: DecisionState;
  proposalClass: string;
  comparisonWins: number;
  beatsOn: ComparisonDimension[];
  losesOn: ComparisonDimension[];
  beats: string[];
  losesTo: string[];
  score: number;
  activation: number;
  value: number;
  readiness: number;
  momentum: "active" | "warming" | "cold";
  whyNow: string[];
  whyNotNow: string[];
  summary: string;
  evidence: ProposalEvidence;
  proposalId: string;
  proposalTitle: string;
  suppressionStatus?: ProposalSuppressionStatus;
  confidenceLevel: "high" | "medium" | "low";
}

export interface TopFocusAlternative {
  repoId: string;
  repoName: string;
  decisionState: DecisionState;
  summary: string;
}

export interface TopFocusContext {
  repoId: string;
  repoName: string;
  whyNow: string[];
  whyNotNext: TopFocusAlternative[];
}

export interface SuppressedProposalEntry {
  proposalId: string;
  repoId: string;
  proposalClass: string;
  /** Only accepted and postponed proposals produce active suppressions. */
  reason: "accepted" | "postponed";
  suppressedUntil?: string;
}

export interface DerivedStateSnapshot {
  version: 1;
  generatedAt: string;
  recommendationCount: number;
  recommendations: Recommendation[];
  topFocusContext: TopFocusContext | null;
  suppressedProposals: SuppressedProposalEntry[];
}

export interface ApprovedProposalRecord {
  proposalId: string;
  repoId: string;
  repoName: string;
  title: string;
  proposalClass: string;
  state: ProposalState;
  decidedAt: string;
  rationale: string;
  expiresAt?: string;
  completedAt?: string;
  supersededBy?: string;
}

export interface ApprovedStateSnapshot {
  version: 1;
  generatedAt: string;
  proposalCount: number;
  proposals: ApprovedProposalRecord[];
}
