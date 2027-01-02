import { STATE_LABEL, RUN_STAGE_LABELS, RUN_STAGES, type RunStageId } from './orchestratorRuns';
import { isBeforeWork } from './runState';
import { stageIds, type PullRequestSummary, type Run, type StageId, type StageLoop } from './types';

export const STAGE_LABELS: Record<StageId, { label: string; shortLabel: string }> = {
  work: { label: 'Work', shortLabel: 'Work' },
  verify: { label: 'Verify', shortLabel: 'Verify' },
  ci: { label: 'CI', shortLabel: 'CI' },
  review: { label: 'Review', shortLabel: 'Review' },
};

export function reviewStatus(pr: PullRequestSummary): { label: string; tone: 'danger' | 'attention' | 'review' } {
  if (pr.unavailableReason) return { label: 'PR state unavailable', tone: 'attention' };
  if (pr.checks.failed > 0) return { label: 'Checks failed', tone: 'danger' };
  if (pr.conflict) return { label: 'Merge conflict', tone: 'attention' };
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
    if (isBeforeWork(run) || index > currentIndex) {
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
  const current = isBeforeWork(run) ? 0 : run.loops.length + (atRoundLimit ? 0 : 1);
  const lastLoop = run.loops.at(-1);
  const head = `Round ${String(current)} of ${String(run.maxRounds)}.`;
  const description = lastLoop ? `${head} Round ${String(run.loops.length)} was sent back by ${returnReason(lastLoop)}` : head;
  return { current, max: run.maxRounds, ...lastRoundMark(run), description };
}

export const STEP_STAGE: Record<StageId, RunStageId> = {
  work: 'work',
  verify: 'checks',
  ci: 'checks',
  review: 'agent_review',
};
export function flowStage(run: Run): RunStageId {
  if (run.status.state === 'completed' && run.pr && (run.pr.review !== 'none' || run.pr.state === 'merged')) return 'review';
  return STEP_STAGE[run.stage];
}
export function stepName(run: Run): string {
  return run.planning ? 'Planning' : STAGE_LABELS[run.stage].label;
}
export function stageName(run: Run): string {
  return run.planning ? 'Planning' : RUN_STAGE_LABELS[flowStage(run)].label;
}
export function pipelineTrack(run: Run) {
  const current = RUN_STAGES.indexOf(flowStage(run));
  return RUN_STAGES.map((id, index) => {
    const returns = run.loops.filter((loop) => loopGate(loop) === id).length;
    const labels = id === 'review' && run.verdict?.decision === 'approved' ? MANAGER_STAGE_LABEL : RUN_STAGE_LABELS[id];
    const base = { id, ...labels, attempt: 1, returns };
    if (index > current || isBeforeWork(run)) return { ...base, state: 'not_started' as const };
    if (index === current) return { ...base, ...currentStage(run), attempt: id === 'review' ? 1 : loopsThrough(run, run.stage).length + 1 };
    const skipped = stageIds.filter((step) => STEP_STAGE[step] === id).every((step) => run.skippedStages.includes(step));
    if (!skipped) return { ...base, state: 'done' as const };
    const noReview = id === 'agent_review' ? { ...NO_REVIEW_LABEL, note: NO_REVIEW_LABEL.label } : {};
    return { ...base, ...noReview, state: 'skipped' as const };
  });
}
export function loopGate(loop: StageLoop): RunStageId {
  return loop.byOwner || loop.byManager ? 'review' : STEP_STAGE[loop.from];
}
const NO_REVIEW_LABEL = { label: 'No review', shortLabel: 'No review' };
export const NO_REVIEW_NOTE = 'No review: no review step fitted this change.';
export const hasNoReview = (run: Pick<Run, 'skippedStages'>) => run.skippedStages.includes('review');
export const MANAGER_STAGE_LABEL = { label: 'Manager', shortLabel: 'Manager' };

export function gateLabel(loop: StageLoop): string {
  return (loop.byManager ? MANAGER_STAGE_LABEL : RUN_STAGE_LABELS[loopGate(loop)]).label;
}
export function returnReason(loop: StageLoop) {
  return `${gateLabel(loop)}: ${loop.reason}`;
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
    const { tone } = reviewStatus(run.pr);
    if (tone === 'danger') return { state: 'failed', label: 'Blocked' };
    if (tone === 'attention') return { state: 'needs_you', label: STATE_LABEL.waiting_input };
  }
  return activitySignal(run);
}
