import { STATE_LABEL, RUN_STAGE_LABELS, RUN_STAGES, type RunStageId, type ListedRun } from './orchestratorRuns';
import { stageIds, type PullRequestSummary, type Run, type StageId, type StageLoop } from './types';

export const STAGE_LABELS: Record<StageId, { label: string; shortLabel: string }> = {
  reproduce: { label: 'Reproduce', shortLabel: 'Repro' },
  implement: { label: 'Implement', shortLabel: 'Impl' },
  refactor: { label: 'Refactor', shortLabel: 'Refac' },
  verify: { label: 'Verify', shortLabel: 'Verify' },
  ci: { label: 'CI', shortLabel: 'CI' },
  review: { label: 'Review', shortLabel: 'Review' },
};

export function reviewStatus(pr: PullRequestSummary): { label: string; tone: 'danger' | 'attention' | 'review' } {
  if (pr.unavailableReason) return { label: 'PR state unavailable', tone: 'attention' };
  if (pr.conflict) return { label: 'Merge conflict', tone: 'danger' };
  if (pr.unresolvedComments > 0) return { label: 'Unresolved comments', tone: 'attention' };
  if (pr.checks.failed > 0) return { label: 'Checks failed', tone: 'danger' };
  if (pr.checks.pending > 0) return { label: 'Checks pending', tone: 'attention' };
  return { label: 'Review ready', tone: 'review' };
}

export type StageBoxState =
  'not_started' | 'working' | 'needs_you' | 'review_ready' | 'waiting' | 'paused' | 'failed' | 'done' | 'skipped' | 'cancelled';

export interface StageBox {
  id: StageId;
  label: string;
  shortLabel: string;
  state: StageBoxState;
  problem?: { label: string; tone: 'danger' | 'attention' };
  attempt: number;
}

type StageState = Pick<StageBox, 'state' | 'problem'>;

export const STAGE_STATES: Record<Exclude<Run['status']['state'], 'completed'>, StageState> = {
  queued: { state: 'not_started' },
  provisioning: { state: 'working' },
  running: { state: 'working' },
  waiting_input: { state: 'needs_you' },
  paused_limit: { state: 'waiting' },
  paused_user: { state: 'paused' },
  failed: { state: 'failed' },
  cancelled: { state: 'cancelled' },
};

function completedStage(run: Run): StageState {
  if (run.pr?.review !== 'awaiting_you') return { state: 'done' };
  const { label, tone } = reviewStatus(run.pr);
  return tone === 'review' ? { state: 'review_ready' } : { state: 'needs_you', problem: { label, tone } };
}

function currentStage(run: Run): StageState {
  const { state } = run.status;
  return state === 'completed' ? completedStage(run) : STAGE_STATES[state];
}

function loopsThrough(run: Run, stage: StageId): StageLoop[] {
  const index = stageIds.indexOf(stage);
  return run.loops.filter((loop) => stageIds.indexOf(loop.to) <= index && index <= stageIds.indexOf(loop.from));
}

export function stageTrack(run: Run): StageBox[] {
  const currentIndex = stageIds.indexOf(run.stage);
  return stageIds.map((id, index) => {
    const base = { id, ...STAGE_LABELS[id] };
    if (run.status.state === 'queued' || index > currentIndex) {
      return { ...base, state: 'not_started', attempt: 1 };
    }
    if (run.skippedStages.includes(id)) return { ...base, state: 'skipped', attempt: 1 };
    return {
      ...base,
      ...(index < currentIndex ? { state: 'done' as const } : currentStage(run)),
      attempt: loopsThrough(run, id).length + 1,
    };
  });
}

export interface RoundSummary {
  current: number;
  max: number;
  mark: '' | '✓' | '✗' | '↩';
  tone: '' | 'success' | 'danger' | 'attention';
  description: string;
}

function lastRoundMark(run: Run): Pick<RoundSummary, 'mark' | 'tone'> {
  if (run.status.state === 'completed') return { mark: '✓', tone: 'success' };
  if (run.status.state === 'failed') return { mark: '✗', tone: 'danger' };
  if (run.loops.length > 0) return { mark: '↩', tone: 'attention' };
  return { mark: '', tone: '' };
}

export function roundSummary(run: Run): RoundSummary {
  const atRoundLimit = run.status.state === 'waiting_input' && run.status.reason === 'round_limit';
  const current = run.status.state === 'queued' ? 0 : run.loops.length + (atRoundLimit ? 0 : 1);
  const lastLoop = run.loops.at(-1);
  const head = `Round ${String(current)} of ${String(run.maxRounds)}.`;
  const description = lastLoop ? `${head} Round ${String(run.loops.length)} was sent back by ${returnReason(lastLoop)}` : head;
  return { current, max: run.maxRounds, ...lastRoundMark(run), description };
}

export const STEP_STAGE: Record<StageId, RunStageId> = {
  reproduce: 'work',
  implement: 'work',
  refactor: 'work',
  verify: 'checks',
  ci: 'checks',
  review: 'agent_review',
};
export function flowStage(run: Run): RunStageId {
  if (run.status.state === 'completed' && run.pr && (run.pr.review !== 'none' || run.pr.state === 'merged')) return 'review';
  return STEP_STAGE[run.stage];
}
export function pipelineTrack(run: Run) {
  const current = RUN_STAGES.indexOf(flowStage(run));
  return RUN_STAGES.map((id, index) => {
    const returns = run.loops.filter((loop) => loopGate(loop) === id).length;
    const base = { id, ...RUN_STAGE_LABELS[id], attempt: 1, returns };
    if (index > current || run.status.state === 'queued') return { ...base, state: 'not_started' as const };
    if (index === current) return { ...base, ...currentStage(run), attempt: id === 'review' ? 1 : loopsThrough(run, run.stage).length + 1 };
    const skipped = stageIds.filter((step) => STEP_STAGE[step] === id).every((step) => run.skippedStages.includes(step));
    return { ...base, state: skipped ? ('skipped' as const) : ('done' as const) };
  });
}
export function stageItems(run: Pick<ListedRun, 'stage' | 'state'>) {
  const current = RUN_STAGES.indexOf(run.stage);
  const active = run.state === 'completed' ? 'not_started' : STAGE_STATES[run.state].state;
  return RUN_STAGES.map((id, index) => {
    const state: StageBoxState = index < current ? 'done' : index === current ? active : 'not_started';
    return { id, ...RUN_STAGE_LABELS[id], state, attempt: 1 };
  });
}
export function loopGate(loop: StageLoop): RunStageId {
  return loop.byOwner ? 'review' : STEP_STAGE[loop.from];
}
export function returnReason(loop: StageLoop) {
  return RUN_STAGE_LABELS[loopGate(loop)].label + ': ' + loop.reason;
}

function activitySignal(run: Run) {
  const { state } = run.status;
  if (state === 'completed' && run.pr?.review === 'awaiting_you') {
    return { state: 'review_ready' as const, label: 'Review' };
  }
  return { state: state === 'completed' ? ('done' as const) : STAGE_STATES[state].state, label: STATE_LABEL[state] };
}

export function runSignal(run: Run): { state: StageBoxState; label: string } {
  if (run.status.state === 'completed' && run.pr?.review === 'awaiting_you') {
    if (reviewStatus(run.pr).tone === 'danger') return { state: 'failed', label: 'Blocked' };
  }
  return activitySignal(run);
}

export function stageActivity(runs: readonly Run[], stage: RunStageId) {
  const groups = new Map<StageBoxState, { label: string; count: number }>();
  for (const run of runs) {
    if (flowStage(run) !== stage) continue;
    const { state, label } = activitySignal(run);
    if (state === 'done' || state === 'cancelled' || state === 'failed') continue;
    groups.set(state, { label, count: (groups.get(state)?.count ?? 0) + 1 });
  }
  return Array.from(groups, ([state, group]) => ({ state, ...group }));
}
