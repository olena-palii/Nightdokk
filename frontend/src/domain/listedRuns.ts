import { formatMoment } from './format';
import {
  READY_LABEL,
  RUN_STAGE_LABELS,
  RUN_STAGES,
  SKIPPED_STAGE_NOTES,
  STATE_LABEL,
  type ListedReason,
  type ListedRun,
  type ListedState,
  type QueueProblem,
  type RoundsCause,
  type RunStageId,
} from './orchestratorRuns';
import { OWNER_MOVE_LABELS } from './ownerMove';
import type { RunStep } from './runDetails';
import { requestProgress, requestQuestionText } from './runPullRequests';
import type { AgentTab } from './route';
import type { RunTrouble } from './runTrouble';
import { STAGE_STATES, type StageBoxState } from './stages';

type Standing = Pick<ListedRun, 'state'> & Partial<Pick<ListedRun, 'approval' | 'pull_request' | 'question'>>;

const isReadyToMerge = ({ pull_request, question }: Standing) => Boolean(pull_request && !pull_request.question && !question);

export const isReadyForYou = (run: Standing) => run.state === 'waiting_input' && (Boolean(run.approval) || isReadyToMerge(run));

export function listedTab(run: Standing): AgentTab {
  const { state } = run;
  if (isReadyForYou(run)) return 'ready';
  if (state === 'waiting_input' || state === 'failed') return 'requests';
  return state === 'completed' || state === 'cancelled' ? 'done' : 'orchestrators';
}

export const branchOf = (run: Pick<ListedRun, 'id'>) => `nightdokk/${run.id}`;

const SHOWN_ID = 8;

export const shortId = (id: string) => id.slice(0, SHOWN_ID);

export function shownState({ state, reason }: Pick<ListedRun, 'state' | 'reason'>): ListedState {
  const stands = (reason?.kind === 'node_unavailable' || reason?.kind === 'no_connection') && listedTab({ state }) === 'orchestrators';
  return stands ? 'paused_limit' : state;
}

export const latestFirst = (a: string, b: string) => Date.parse(b) - Date.parse(a);
const finishedAt = (run: ListedRun) => run.finished_at ?? run.updated_at;

const STATE_RANK: Partial<Record<ListedRun['state'], number>> = { failed: 0, waiting_input: 1 };
export const rank = (run: Pick<ListedRun, 'state'>) => STATE_RANK[run.state] ?? 2;

export function runsOnTab(runs: readonly ListedRun[], tab: AgentTab, term = ''): ListedRun[] {
  const matches = (run: ListedRun) =>
    [branchOf(run), run.title, listedSignal(run).label].some((value) => value.toLowerCase().includes(term));
  const listed = runs.filter((run) => listedTab(run) === tab && matches(run));
  if (tab === 'done') return listed.sort((a, b) => latestFirst(finishedAt(a), finishedAt(b)));
  return listed.sort((a, b) => rank(a) - rank(b) || latestFirst(a.updated_at, b.updated_at));
}

export function listedSignal(run: Standing & Pick<ListedRun, 'reason'>): { state: StageBoxState; label: string } {
  if (isReadyForYou(run)) return { state: 'review_ready', label: READY_LABEL };
  const state = shownState(run);
  return { state: state === 'completed' ? 'done' : STAGE_STATES[state].state, label: STATE_LABEL[state] };
}

const isSkipped = (run: Pick<ListedRun, 'skipped_stages'>, id: RunStageId) => run.skipped_stages.includes(id);

function passedStage(run: Pick<ListedRun, 'skipped_stages'>, id: RunStageId): { state: StageBoxState; note?: string } {
  return isSkipped(run, id) ? { state: 'skipped', note: SKIPPED_STAGE_NOTES[id] } : { state: 'done' };
}

export function listedStages(
  run: Pick<ListedRun, 'stage' | 'skipped_stages' | 'state' | 'reason' | 'approval' | 'pull_request' | 'question'>,
) {
  const current = RUN_STAGES.indexOf(run.stage);
  const here: StageBoxState = run.state === 'completed' && run.stage !== 'review' ? 'not_started' : listedSignal(run).state;
  return RUN_STAGES.map((id, index) => {
    const standing = index < current ? passedStage(run, id) : { state: index === current ? here : ('not_started' as const) };
    return { id, ...RUN_STAGE_LABELS[id], ...standing, attempt: 1 };
  });
}

const STILL: Record<RoundsCause, string> = {
  checks: 'failed its checks',
  forbidden_mention: 'had a secret or a forbidden mention in its commits',
  conflict: 'had a conflict with the main branch',
  comments: 'had open comments',
};

const WORK_FAILURES = {
  step_failed: () => 'failed',
  retries_exhausted: () => 'failed after its retries',
  rounds_exhausted: ({ cause, rounds }: Extract<ListedReason, { kind: 'rounds_exhausted' }>) =>
    `still ${STILL[cause ?? 'checks']} after ${String(rounds)} rounds`,
  launch_failed: ({ error }: { error: string }) => `could not start: ${error}`,
  branch_fetch_failed: ({ error }: { error: string }) => `finished, but its commits could not be fetched: ${error}`,
};

function failureText(reason: ListedReason | null): string {
  if (reason?.kind === 'profile_unreadable') return `The stored profile of the run could not be read: ${reason.error}`;
  if (reason !== null && 'step_id' in reason) {
    const say = WORK_FAILURES[reason.kind] as (reason: ListedReason) => string;
    return `The work ${say(reason)}`;
  }
  return (reason?.kind === 'session_failed' && reason.error) || STATE_LABEL.failed;
}

export interface ListedStatus {
  lead: string | null;
  text: string;
}

function waitingStatus({ question, pull_request }: ListedRun): ListedStatus {
  if (question) return { lead: OWNER_MOVE_LABELS.question, text: question.prompt };
  const asked = pull_request && requestQuestionText(pull_request);
  if (asked) return { lead: OWNER_MOVE_LABELS.question, text: asked };
  return { lead: OWNER_MOVE_LABELS.review, text: READY_LABEL };
}

function overloadedStatus(resumeAt: Date): ListedStatus {
  const lead = resumeAt.getTime() > Date.now() ? `Next try after ${formatMoment(resumeAt)}` : null;
  return { lead, text: 'The AI is overloaded. Continues by itself' };
}

export function pausedStatus({ reason }: Pick<ListedRun, 'reason'>): ListedStatus {
  if (reason?.kind === 'overloaded') return overloadedStatus(new Date(reason.resume_at));
  if (reason?.kind !== 'usage_limit' && reason?.kind !== 'retrying') return { lead: null, text: STATE_LABEL.paused_limit };
  return {
    lead: `Resumes ${formatMoment(new Date(reason.resume_at))}`,
    text: reason.kind === 'retrying' ? `Will try again: ${reason.error}` : 'Waits for a usage limit to reset',
  };
}

const QUEUE_TEXTS: Partial<Record<QueueProblem, string>> = {
  usage_limit: 'Waits for a usage limit to reset',
  overloaded: 'The AI is overloaded. Starts by itself',
};

function queuedStatus({ reason }: ListedRun): ListedStatus {
  if (reason?.kind !== 'held') return { lead: null, text: 'Waits for a free place' };
  const { kind, message, until } = reason.hold;
  if (until !== null) return { lead: `Starts after ${formatMoment(new Date(until))}`, text: QUEUE_TEXTS[kind] ?? message };
  return { lead: null, text: kind === 'usage_limit' ? 'Paused runs continue first' : message };
}

const stateOnly = ({ state }: ListedRun): ListedStatus => ({ lead: null, text: STATE_LABEL[state] });

const workingStatus = (run: ListedRun): ListedStatus => ({
  lead: RUN_STAGE_LABELS[run.stage].label,
  text: run.stage === 'checks' && run.pull_request ? requestProgress(run.pull_request) : STATE_LABEL[run.state],
});

const STATUS_OF: Record<ListedState, (run: ListedRun) => ListedStatus> = {
  queued: queuedStatus,
  provisioning: workingStatus,
  running: workingStatus,
  waiting_input: waitingStatus,
  paused_limit: pausedStatus,
  paused_user: stateOnly,
  completed: stateOnly,
  failed: ({ reason }) => ({ lead: null, text: failureText(reason) }),
  cancelled: stateOnly,
};

export const HELD_UP: Partial<Record<ListedReason['kind'], string>> = {
  cancelling: 'The agent is being stopped',
  node_unavailable: 'Podman is not responding',
  no_connection: 'Waiting for connection. Continues by itself',
  signed_out: 'The AI is signed out. Continues after you sign in',
};

export function listedStatus(run: ListedRun): ListedStatus {
  const stands = listedTab(run) !== 'done' || run.reason?.kind === 'cancelling';
  const heldUp = run.reason && stands ? HELD_UP[run.reason.kind] : undefined;
  return heldUp === undefined ? STATUS_OF[run.state](run) : { lead: null, text: heldUp };
}

export const workLabel = (steps: readonly RunStep[], index: number) => (steps.length > 1 ? `Work ${String(index + 1)}` : 'Work');

function stoppedText({ steps, reason }: { steps: readonly RunStep[]; reason: ListedReason | null }): string {
  const text = failureText(reason);
  const ofStep = reason?.kind === 'step_failed' || reason?.kind === 'retries_exhausted' ? reason.step_id : null;
  const failed = ofStep === null ? undefined : steps.filter((step) => step.step_id === ofStep).at(-1);
  return failed?.reason?.kind === 'session_failed' && failed.reason.error ? `${text}: ${failed.reason.error}` : text;
}

export function listedTrouble(run: ListedRun, steps: readonly RunStep[]): RunTrouble | null {
  if (run.state === 'failed') return { tone: 'danger', text: stoppedText({ steps, reason: run.reason }) };
  const { lead, text } = listedStatus(run);
  if (shownState(run) === 'paused_limit' || (run.state === 'queued' && run.reason?.kind === 'held')) {
    return { tone: 'quiet', text: lead === null ? text : `${text}. ${lead}` };
  }
  return run.state === 'waiting_input' && !isReadyForYou(run) ? { tone: 'attention', text } : null;
}

export function skippedNotes(run: Pick<ListedRun, 'skipped_stages'>): string {
  return run.skipped_stages.flatMap((id) => SKIPPED_STAGE_NOTES[id] ?? []).join('. ');
}

export function secondsSoFar({ started_at, finished_at }: Pick<ListedRun, 'started_at' | 'finished_at'>, now: number): number | null {
  if (started_at === null) return null;
  const end = finished_at === null ? now : Date.parse(finished_at);
  return Math.max(0, Math.floor((end - Date.parse(started_at)) / 1000));
}

export const tokensOf = ({ usage }: Pick<ListedRun, 'usage'>) => usage.input_tokens + usage.output_tokens;

export function localDay(moment: Date): string {
  const parts = [moment.getMonth() + 1, moment.getDate()].map((part) => String(part).padStart(2, '0'));
  return [String(moment.getFullYear()).padStart(4, '0'), ...parts].join('-');
}

export const finishDay = (run: ListedRun) => localDay(new Date(finishedAt(run)));
