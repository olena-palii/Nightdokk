import type { ListedState } from './orchestratorRuns';
import type { SessionRecord, SessionOfRun } from './sessionTypes';
import { claudeEfforts, standardEfforts, type EffortLevel } from './effort';
import type { NoteProperties } from './vault';
import type { Priority } from './priority';
import type { IssueOrigin, RunIssueDecision } from './runIssues';
import type { ChangeDiagramSpec, ChangeGroup, PlanDeviation, PlanOmission } from './runInsights';

export type ProviderId = 'claude' | 'codex' | 'antigravity';

export const waitingReasons = [
  'question',
  'plan_approval',
  'permission',
  'auth',
  'rate_limit',
  'cost_limit',
  'time_limit',
  'round_limit',
  'checks_minutes',
  'blocked',
] as const;
export type WaitingReason = (typeof waitingReasons)[number];

export type RunStatus =
  | { state: 'waiting_input'; reason: WaitingReason }
  | { state: 'paused_limit'; resumeAt: string }
  | { state: Exclude<ListedState, 'paused_limit' | 'waiting_input'> };

export const stageIds = ['reproduce', 'implement', 'refactor', 'verify', 'ci', 'review'] as const;
export type StageId = (typeof stageIds)[number];

export type PullRequestCondition = 'ci' | 'conflict' | 'comments';

export interface StageLoop {
  from: StageId;
  to: StageId;
  reason: string;
  atMin: number;
  byOwner?: true;
  byManager?: true;
  unmet?: PullRequestCondition;
}

export type ProjectIcon = string;

export type PaletteId = 'default' | 'paper' | 'ivory' | 'linen' | 'mist' | 'sage' | 'stone' | 'heather' | 'lagoon' | 'iris' | 'guava';

export interface PrototypeProject {
  icon: ProjectIcon;
  id: string;
  name: string;
  key: string;
  repoPath: string;
  worktreesRoot: string;
  vaultFolder: string;
  paletteId: PaletteId | null;
}

export type StepState = 'done' | 'running' | 'waiting' | 'failed' | 'cancelled' | 'pending';

const claudeModel = (name: string) => ({
  provider: 'claude' as const,
  name,
  versionName: (version: string) => `${name} ${version}`,
  efforts: claudeEfforts,
  defaultEffort: 'medium' as const,
});

export const runModels = {
  'claude-opus': claudeModel('Opus'),
  'claude-sonnet': claudeModel('Sonnet'),
  'claude-haiku': claudeModel('Haiku'),
  'gpt-sol': {
    provider: 'codex',
    name: 'GPT Sol',
    versionName: (version: string) => `GPT-${version} Sol`,
    efforts: standardEfforts,
    defaultEffort: 'medium',
  },
  'gemini-neon': {
    provider: 'antigravity',
    name: 'Gemini Neon',
    versionName: (version: string) => `Gemini ${version} Neon`,
    efforts: standardEfforts,
    defaultEffort: 'medium',
  },
} as const satisfies Record<
  string,
  {
    provider: ProviderId;
    name: string;
    versionName: (version: string) => string;
    efforts: readonly EffortLevel[];
    defaultEffort: EffortLevel;
  }
>;

export type RunModelId = keyof typeof runModels;
export const runModelIds = Object.keys(runModels) as RunModelId[];

export interface ModelRecord {
  model: RunModelId;
  modelVersion: string | null;
}

export function modelName(model: RunModelId, version: string | null | undefined): string {
  return version ? runModels[model].versionName(version) : runModels[model].name;
}

export const runProvider = (run: Pick<Run, 'model'>): ProviderId => runModels[run.model].provider;

export interface RunStep {
  id: string;
  stage?: StageId;
  label: string;
  model: RunModelId;
  modelVersion: string | null;
  effort: EffortLevel;
  agent: string | null;
  state: StepState;
  attempts: number;
  minutes: number;
  tokens: number;
  costUsd: number | null;
}

type ActivityKind = 'text' | 'ask' | 'reply' | 'warn' | 'error' | 'done';

export type ToolKind = 'bash' | 'edit' | 'read';

export interface ToolCall {
  id: string;
  status: 'awaiting_approval' | 'running' | 'done' | 'error' | 'denied';
  output?: string;
  seconds?: number;
  approval?: { approved: boolean; reason?: string };
}

export type SessionOrigin = 'nightdokk' | 'claude-desktop' | 'terminal';
export type RunCategory = 'manager' | 'blind_test';

export interface AgentTodo {
  title: string;
  status: 'pending' | 'in_progress' | 'done';
}

export type StreamEvent = {
  stage: StageId;
  minutesAgo: number;
  at: string;
  text: string;
} & (
  | { kind: ActivityKind }
  | { kind: ToolKind; call?: ToolCall }
  | { kind: 'think'; seconds?: number }
  | { kind: 'todos'; todos: readonly AgentTodo[] }
  | { kind: 'message'; files: readonly File[]; delivery: 'queued' | 'sent' | 'interrupt' | 'cancelled'; from?: string }
);
export type StreamKind = StreamEvent['kind'];

export interface ReviewFinding {
  id: string;
  priority: Priority;
  title: string;
  location: string;
  status: 'open' | 'fixed' | 'dismissed';
  foundBy: string | null;
  tags: readonly string[];
}

export interface FileChange {
  path: string;
  added: number;
  removed: number;
  uncommitted: boolean;
}

export type { ChangeDiagramSpec, ChangeGroup, PlanDeviation, PlanOmission } from './runInsights';

export interface RunCommit {
  sha: string;
  message: string;
}

export interface PlanArtifact {
  kind: 'plan';
  name: 'PLAN.md';
  size: string;
  steps: readonly string[];
  answers: readonly PlanAnswer[];
}

export type RunArtifact = PlanArtifact | { kind: 'report' | 'screenshot' | 'log'; name: string; size: string };

export interface RunEvent {
  atMin: number;
  kind: 'ask' | 'reply' | 'limit' | 'pr' | 'fail' | 'cancel';
  label: string;
}

export interface PullRequestSummary {
  number: number;
  title: string;
  state: 'draft' | 'open' | 'merged' | 'closed';
  checks: { passed: number; failed: number; pending: number };
  review: 'awaiting_you' | 'approved' | 'none';
  conflict: boolean;
  unresolvedComments: number;
  unavailableReason: string | null;
}

export type RunBudget = { unit: 'usd'; max: number } | { unit: 'tokens'; max: number };

export interface RunLimits {
  maxRounds: number;
  maxBudgetUsd: number;
  maxTokens: number;
}

export interface RunProof {
  reproduce: { command: string; expected: string; actual: string } | null;
  verify: {
    checked: readonly string[];
    notChecked: readonly string[];
    skipped: readonly string[];
  } | null;
}

export type ScreenKind = 'table' | 'dialog' | 'chart';

export interface ReviewScreen {
  id: string;
  title: string;
  caption: string;
  kind: ScreenKind;
  change: 'new' | 'changed' | 'unchanged';
}

export interface AcceptanceCriterion {
  text: string;
  met: boolean;
  evidence: string;
}

export const choiceKeys = ['A', 'B', 'C', 'D'] as const;
export type ChoiceKey = (typeof choiceKeys)[number];

export interface ReportOption {
  label: string;
  preview: { kind: 'capture'; screen: ScreenKind } | { kind: 'page'; heading: string; detail: string; action: string };
}

export type ReportBlock =
  | { kind: 'text'; title: string; body: string }
  | { kind: 'criteria' }
  | { kind: 'deviations'; items: readonly PlanDeviation[] }
  | { kind: 'omissions'; items: readonly PlanOmission[] }
  | { kind: 'comparison'; screens: readonly [ReviewScreen, ...ReviewScreen[]] }
  | { kind: 'choices'; title: string; options: Record<ChoiceKey, ReportOption>; selected: ChoiceKey | null }
  | {
      kind: 'chart';
      title: string;
      unit: string;
      samples: number;
      before: string;
      after: string;
      rows: readonly { label: string; before: number; after: number }[];
    };

export interface RunReviewReport {
  summary: string;
  criteria: AcceptanceCriterion[];
  blocks: readonly ReportBlock[];
}

export interface RunVerdict {
  managerId: string;
  decision: 'approved' | 'left';
  reason: string;
}

export interface Run {
  id: string;
  archived?: true;
  agentSessions?: readonly AgentSession[];
  agentOf?: SessionOfRun;
  profile: string;
  report: string;
  kind: 'orchestrator' | 'job';
  projectId: string;
  title: string;
  workflow: string | null;
  model: RunModelId;
  modelVersion: string | null;
  effort: EffortLevel;
  status: RunStatus;
  origin?: SessionOrigin;
  planning?: TaskPlan | undefined;
  category?: RunCategory;
  stage: StageId;
  skippedStages: readonly StageId[];
  now: string;
  question: string | null;
  branch: string;
  base: string;
  worktree: string;
  head: string;
  steps: RunStep[];
  loops: readonly StageLoop[];
  events: readonly RunEvent[];
  maxRounds: number;
  budget: RunBudget | null;
  proof: RunProof;
  pr: PullRequestSummary | null;
  verdict?: RunVerdict | undefined;
  tags: string[];
  updatedMinAgo: number;
  elapsedSec: number;
  contextPercent: number | null;
  stream: StreamEvent[];
  findings: ReviewFinding[];
  commits: readonly RunCommit[];
  files: FileChange[];
  changeDiagram?: ChangeDiagramSpec;
  changeGroups?: readonly ChangeGroup[];
  worktreeRemoved: boolean;
  diffTruncated: boolean;
  artifacts: readonly RunArtifact[];
  review: RunReviewReport;
}

export const inboxTargets = ['task', 'note', 'issue', 'idea'] as const;
export type InboxTarget = (typeof inboxTargets)[number];

export type InboxConversion = { text: string; place: string; images: number } & (
  | { target: 'task'; boardId: string }
  | { target: 'note'; noteId: string }
  | { target: 'issue'; issueId: string }
  | { target: 'idea'; designId: string }
);

export const soundEvents = ['request', 'ready', 'limit'] as const;
export type SoundEvent = (typeof soundEvents)[number];

export interface SoundSettings {
  enabled: boolean;
  volume: number;
}

export interface InboxImage {
  id: string;
  name: string;
  url: string;
}

export interface InboxItem {
  id: string;
  text: string;
  projectId: string | null;
  createdMinAgo: number;
  images?: readonly InboxImage[];
}

export const boardColumns = ['backlog', 'ready', 'doing', 'review', 'done'] as const;
export type BoardColumn = (typeof boardColumns)[number];

export interface Board {
  id: string;
  key: string;
  projectId: string;
  name: string;
  archived?: boolean;
}

export interface DescriptionVersion {
  text: string;
  author: string;
  at: string;
}

export interface Ticket {
  id: string;
  key: string;
  boardId: string;
  title: string;
  versions?: readonly DescriptionVersion[];
  files?: readonly File[];
  images?: readonly InboxImage[];
  comments?: readonly TaskComment[];
  relatedTo?: readonly string[];
  history?: readonly StatusChange[];
  type?: TicketType;
  parentId: string | null;
  work: TaskWork;
  pastRunIds?: readonly string[];
  priority: Priority | null;
  waitsFor: readonly string[];
}

export interface StatusChange<Status = BoardColumn> {
  at: string;
  from: Status | null;
  to: Status;
  by: string;
  reason: string;
}

export type Story = Ticket;

export type BoardTask = Ticket;

export interface PlanAnswer {
  question: string;
  answer: string;
}

export type TaskPlan =
  | { state: 'thinking'; answers: readonly PlanAnswer[] }
  | { state: 'question'; question: string; answers: readonly PlanAnswer[] }
  | { state: 'awaiting_approval'; steps: readonly string[]; answers: readonly PlanAnswer[] };

type UnlinkedTaskWork = { kind: 'human'; column: BoardColumn; wontDo?: true } | { kind: 'to_start' };

export type TaskWork = UnlinkedTaskWork | { kind: 'agent'; runId: string; previousWork?: UnlinkedTaskWork; allowed?: true };

export type TaskAssignee = 'you' | 'agent';

export type TaskCommentKind = 'note' | 'learned' | 'must_check';

export interface TaskComment {
  id: string;
  kind: TaskCommentKind;
  author: string;
  text: string;
  createdMinAgo: number;
  checked?: boolean;
}

export const taskTypes = ['task', 'bug'] as const;
export type TaskType = (typeof taskTypes)[number];

export type TicketType = TaskType | 'story';

export interface BoardChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
}

export interface KnowledgeNote {
  images?: readonly InboxImage[];
  id: string;
  path: string;
  title: string;
  projectId: string | null;
  properties: NoteProperties;
  body: string;
  runIds: readonly string[];
}

export interface IssueRecord {
  images?: readonly InboxImage[];
  source: 'agent' | 'review';
  id: string;
  key: string;
  projectId: string;
  runId: string | null;
  title: string;
  severity: Priority;
  tags: string[];
  date: string;
  time: string;
  state: 'open' | 'resolved';
  taskIds: readonly string[];
  foundBy?: string;
  origin?: IssueOrigin;
  decision?: RunIssueDecision;
}

export {
  coreFocusMetrics,
  type CoreFocusMetric,
  type ExperimentCategory,
  type ExperimentRecord,
  type ExperimentStatus,
  type FocusMetric,
} from './experiment';

export type { NodeHealth } from './nodeHealth';
export interface ProviderLimit {
  provider: ProviderId;
  windows: { kind: '5h' | '7d'; remainingPct: number; resetsIn?: string }[] | null;
  reachedResetsIn?: string;
  signIn?: 'missing' | 'trying';
}
export type { AgentTelemetry, SkillInvocation, SkillInvocations } from './runInsights';
export type AgentSession = SessionRecord<StreamEvent>;
export type { SessionOfRun } from './sessionTypes';
