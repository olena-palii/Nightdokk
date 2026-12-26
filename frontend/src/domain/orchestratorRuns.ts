export const RUN_STAGES = ['work', 'checks', 'agent_review', 'review'] as const;
export type RunStageId = (typeof RUN_STAGES)[number];
export const RUN_STAGE_LABELS: Record<RunStageId, { label: string; shortLabel: string }> = {
  work: { label: 'Work', shortLabel: 'Work' },
  checks: { label: 'Checks', shortLabel: 'G1 Checks' },
  agent_review: { label: 'Agent review', shortLabel: 'G2 Review' },
  review: { label: 'You', shortLabel: 'You' },
};
export const runStageHeadings = RUN_STAGES.map((id) => ({ id, ...RUN_STAGE_LABELS[id] }));
export type ListedState =
  'queued' | 'provisioning' | 'running' | 'waiting_input' | 'paused_limit' | 'paused_user' | 'completed' | 'failed' | 'cancelled';

export type ListedReason =
  | { kind: 'usage_limit'; resume_at: string }
  | { kind: 'node_unavailable' }
  | { kind: 'retrying'; resume_at: string; error: string }
  | { kind: 'session_failed'; error: string | null }
  | { kind: 'profile_unreadable'; error: string }
  | { kind: 'step_failed' | 'retries_exhausted'; step_id: string }
  | { kind: 'rounds_exhausted'; step_id: string; rounds: number; cause?: 'checks' | 'forbidden_mention' }
  | { kind: 'launch_failed' | 'branch_fetch_failed'; step_id: string; error: string };

export interface ListedRun {
  stage: RunStageId;
  id: string;
  title: string;
  state: ListedState;
  reason: ListedReason | null;
  current_step_id: string | null;
  usage: { input_tokens: number; output_tokens: number };
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  updated_at: string;
}

export type Connection = 'loading' | 'live' | 'offline';

export const RUN_FILTERS = ['all', 'needs-you', 'running', 'finished'] as const;
export const RUN_SORTS = ['needs-you', 'newest', 'tokens'] as const;
export type RunFilter = (typeof RUN_FILTERS)[number];
export type RunSort = (typeof RUN_SORTS)[number];
export interface RunsQuery {
  filter: RunFilter;
  sort: RunSort;
}

const DEFAULT_QUERY: RunsQuery = { filter: 'all', sort: 'needs-you' };

const FINISHED: readonly ListedState[] = ['completed', 'failed', 'cancelled'];
const ACTIVE: readonly ListedState[] = ['queued', 'provisioning', 'running', 'waiting_input', 'paused_limit', 'paused_user'];

export function needsYou(run: ListedRun): boolean {
  return run.state === 'waiting_input' || run.state === 'failed' || run.reason?.kind === 'node_unavailable';
}

export function isFinished(run: ListedRun): boolean {
  return FINISHED.includes(run.state);
}

export function needsYouCount(runs: readonly ListedRun[]): number {
  return runs.filter(needsYou).length;
}

function oneOf<T extends string>(options: readonly T[], value: string | null, fallback: T): T {
  return options.find((option) => option === value) ?? fallback;
}

export function parseRunsQuery(search: string): RunsQuery {
  const params = new URLSearchParams(search);
  return {
    filter: oneOf(RUN_FILTERS, params.get('filter'), DEFAULT_QUERY.filter),
    sort: oneOf(RUN_SORTS, params.get('sort'), DEFAULT_QUERY.sort),
  };
}

export function formatRunsQuery(query: RunsQuery): string {
  const params = new URLSearchParams();
  if (query.filter !== DEFAULT_QUERY.filter) params.set('filter', query.filter);
  if (query.sort !== DEFAULT_QUERY.sort) params.set('sort', query.sort);
  const text = params.toString();
  return text ? `?${text}` : '';
}

function matchesFilter(run: ListedRun, filter: RunFilter): boolean {
  if (filter === 'needs-you') return needsYou(run);
  if (filter === 'running') return ACTIVE.includes(run.state);
  if (filter === 'finished') return isFinished(run);
  return true;
}

export const tokenSum = (usage: { input_tokens: number; output_tokens: number }) => usage.input_tokens + usage.output_tokens;
const tokens = (run: ListedRun) => tokenSum(run.usage);
const byTime = (a: string, b: string) => Date.parse(b) - Date.parse(a);

const COMPARE: Record<RunSort, (a: ListedRun, b: ListedRun) => number> = {
  'needs-you': (a, b) => Number(needsYou(b)) - Number(needsYou(a)) || byTime(a.updated_at, b.updated_at),
  newest: (a, b) => byTime(a.created_at, b.created_at),
  tokens: (a, b) => tokens(b) - tokens(a),
};

export function visibleRuns(runs: readonly ListedRun[], { filter, sort }: RunsQuery): ListedRun[] {
  return runs.filter((run) => matchesFilter(run, filter)).sort(COMPARE[sort]);
}

export function holdOrder(held: readonly string[], fresh: readonly ListedRun[]): ListedRun[] {
  const rank = new Map(held.map((id, index) => [id, index]));
  const known = fresh.filter((run) => rank.has(run.id)).sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
  return [...known, ...fresh.filter((run) => !rank.has(run.id))];
}

export const STATE_LABEL: Record<ListedState, string> = {
  queued: 'Queued',
  provisioning: 'Working',
  running: 'Working',
  waiting_input: 'Needs you',
  paused_limit: 'Paused',
  paused_user: 'Paused',
  completed: 'Done',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

export function stateLabel(run: ListedRun, connection: Connection): string {
  return connection === 'offline' && !isFinished(run) ? 'Unknown' : STATE_LABEL[run.state];
}

function roundsText(reason: Extract<ListedReason, { kind: 'rounds_exhausted' }>): string {
  const what = reason.cause === 'forbidden_mention' ? 'had a forbidden mention in its commits' : 'failed its checks';
  return `Step ${reason.step_id} still ${what} after ${String(reason.rounds)} rounds`;
}

function failure(reason: ListedReason | null): string {
  if (reason === null) return 'Failed';
  switch (reason.kind) {
    case 'session_failed':
      return reason.error ? `Failed: ${reason.error}` : 'Failed';
    case 'step_failed':
      return `Step ${reason.step_id} failed`;
    case 'retries_exhausted':
      return `Step ${reason.step_id} failed after its retries`;
    case 'rounds_exhausted':
      return roundsText(reason);
    case 'launch_failed':
      return `Step ${reason.step_id} could not start: ${reason.error}`;
    case 'branch_fetch_failed':
      return `Step ${reason.step_id} finished, but its branch could not be fetched: ${reason.error}`;
    case 'profile_unreadable':
      return `The run could not go on, because its stored profile could not be read: ${reason.error}`;
    default:
      return 'Failed';
  }
}

const inStep = (run: ListedRun, text: string) => (run.current_step_id === null ? text : `${text} in step ${run.current_step_id}`);

const WHY: Record<ListedState, (run: ListedRun) => string> = {
  waiting_input: (run) =>
    run.current_step_id === null ? 'Waiting for your approval' : `Waiting for your approval of step ${run.current_step_id}`,
  failed: (run) => failure(run.reason),
  paused_limit: (run) => (run.reason?.kind === 'retrying' ? `Will try again: ${run.reason.error}` : 'Waiting for a usage limit to reset'),
  running: (run) => inStep(run, 'Running'),
  queued: () => 'Waiting for a free slot',
  provisioning: (run) => inStep(run, 'Preparing'),
  paused_user: () => 'Paused by you',
  completed: () => 'Finished',
  cancelled: () => 'Cancelled',
};

export function whyLine(run: ListedRun, connection: Connection): string {
  if (connection === 'offline' && !isFinished(run)) return 'No live connection: its state is not known';
  if (run.reason?.kind === 'node_unavailable') return 'Podman is not responding';
  return WHY[run.state](run);
}

export function durationSeconds(run: ListedRun): number | null {
  if (run.started_at === null || run.finished_at === null) return null;
  return Math.max(0, Math.round((Date.parse(run.finished_at) - Date.parse(run.started_at)) / 1000));
}

export function tokenTotal(run: ListedRun): number | null {
  const total = tokens(run);
  return total === 0 ? null : total;
}

export function titleWithCount(base: string, count: number): string {
  return count > 0 ? `(${String(count)}) ${base}` : base;
}

export function formatSpan(seconds: number): string {
  if (seconds < 60) return `${String(seconds)}s`;
  if (seconds < 3600) return `${String(Math.floor(seconds / 60))}m ${String(seconds % 60)}s`;
  return `${String(Math.floor(seconds / 3600))}h ${String(Math.floor((seconds % 3600) / 60))}m`;
}

export function splitTags(text: string): string[] {
  return text
    .split(',')
    .map((tag) => tag.trim())
    .filter((tag) => tag !== '');
}
