import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { STATE_LABEL } from './orchestratorRuns';
import { reviewStatus, STAGE_LABELS } from './stages';
import { isBeforeWork } from './runState';
import type { PullRequestSummary, Run, RunCategory, RunEvent, RunStep, WaitingReason } from './types';

dayjs.extend(relativeTime);

export type StatusTone = 'attention' | 'review' | 'danger' | 'limit' | 'run' | 'done' | 'quiet';

const WAITING_LABELS: Record<WaitingReason, string> = {
  question: STATE_LABEL.waiting_input,
  plan_approval: `${STATE_LABEL.waiting_input} · plan`,
  permission: `${STATE_LABEL.waiting_input} · permission`,
  auth: `${STATE_LABEL.waiting_input} · sign in`,
  rate_limit: `${STATE_LABEL.waiting_input} · rate limit`,
  cost_limit: `${STATE_LABEL.waiting_input} · token limit`,
  time_limit: `${STATE_LABEL.waiting_input} · time limit`,
  round_limit: `${STATE_LABEL.waiting_input} · round limit`,
  checks_minutes: `${STATE_LABEL.waiting_input} · CI minutes`,
  blocked: `${STATE_LABEL.waiting_input} · blocked`,
};

type FixedStatusState = Exclude<Run['status']['state'], 'waiting_input' | 'paused_limit' | 'completed'>;

export const RUNNING_STATUS = { label: STATE_LABEL.running, tone: 'quiet' } as const;

const FIXED_STATUSES: Record<FixedStatusState, { label: string; tone: StatusTone }> = {
  failed: { label: STATE_LABEL.failed, tone: 'danger' },
  running: RUNNING_STATUS,
  provisioning: { label: STATE_LABEL.provisioning, tone: 'quiet' },
  queued: { label: STATE_LABEL.queued, tone: 'quiet' },
  paused_user: { label: STATE_LABEL.paused_user, tone: 'quiet' },
  cancelled: { label: STATE_LABEL.cancelled, tone: 'quiet' },
};

export function runStatus(run: Run): { label: string; tone: StatusTone } {
  const { status } = run;
  switch (status.state) {
    case 'waiting_input':
      return { label: WAITING_LABELS[status.reason], tone: 'attention' };
    case 'paused_limit':
      return { label: run.archived ? STATE_LABEL.paused_limit : `Resumes ${status.resumeAt}`, tone: 'quiet' };
    case 'completed':
      return run.pr?.review === 'awaiting_you' ? reviewStatus(run.pr) : { label: STATE_LABEL.completed, tone: 'done' };
    default:
      return { ...FIXED_STATUSES[status.state] };
  }
}

const TONE_RANK: Record<StatusTone, number> = {
  danger: 0,
  attention: 1,
  review: 2,
  limit: 3,
  run: 4,
  quiet: 5,
  done: 6,
};

export function needsAttention(run: Run): boolean {
  if (run.archived) return false;
  const { tone } = runStatus(run);
  return tone === 'attention' || tone === 'danger' || tone === 'review';
}

export type RunSourceFilter = 'working' | 'external' | RunCategory;

export function runSource(run: Run): RunSourceFilter {
  if ((run.origin ?? 'nightdokk') !== 'nightdokk') return 'external';
  return run.category ?? 'working';
}

export function isWorkingRun(run: Run): boolean {
  return runSource(run) === 'working';
}

export function isOwnRun(run: Run): boolean {
  return (run.origin ?? 'nightdokk') === 'nightdokk';
}

export function hasWorktree(run: Run): boolean {
  return !run.worktreeRemoved && !isBeforeWork(run);
}

export function hasUncommittedChanges(run: Run): boolean {
  return hasWorktree(run) && run.files.some((file) => file.uncommitted);
}

export function byAttention(a: Run, b: Run): number {
  return TONE_RANK[runStatus(a).tone] - TONE_RANK[runStatus(b).tone] || a.updatedMinAgo - b.updatedMinAgo;
}

export function formatTokens(tokens: number): string {
  const whole = Math.round(tokens);
  if (whole < 1_000) return String(whole);
  const thousands = Math.round(whole / 1_000);
  if (thousands < 1_000) return `${String(thousands)}k`;
  return `${(whole / 1_000_000).toFixed(2)}M`;
}

export function formatUsd(usd: number): string {
  return `$${usd.toFixed(2)}`;
}

export function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${String(minutes)}m`;
  if (minutes < 1440) return `${String(Math.floor(minutes / 60))}h ${String(minutes % 60)}m`;
  return `${String(Math.floor(minutes / 1440))}d`;
}

export function formatSpan(seconds: number): string {
  return seconds < 60 ? formatElapsed(seconds) : formatMinutes(Math.floor(seconds / 60));
}

const AGO_LIMIT_MINUTES = 6.5 * 24 * 60;
const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const DAY_AND_YEAR = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function formatAgo(minutes: number, now = Date.now()): string {
  if (minutes === 0) return 'just now';
  const moment = dayjs(now).subtract(minutes, 'minute');
  if (minutes < AGO_LIMIT_MINUTES) return moment.from(now);
  return (moment.year() === dayjs(now).year() ? DAY : DAY_AND_YEAR).format(moment.toDate());
}

const MOMENT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const CLOCK = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });

export const localTime = (at: string) => CLOCK.format(new Date(at));

export function formatMoment(date: Date): string {
  return MOMENT.format(date);
}

export function formatElapsed(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  if (total < 60) return `${String(total)}s`;
  if (total < 3600) {
    const mins = Math.floor(total / 60);
    const secs = total % 60;
    return `${String(mins)}m ${String(secs)}s`;
  }
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  return `${String(hours)}h ${String(mins)}m`;
}

export interface RunTotals {
  tokens: number;
  costUsd: number;
  costComplete: boolean;
  minutes: number;
}

export function runTotals(run: Run): RunTotals {
  const reached = run.steps.filter((step) => step.state !== 'pending');
  return {
    tokens: reached.reduce((sum, step) => sum + step.tokens, 0),
    costUsd: reached.reduce((sum, step) => sum + (step.costUsd ?? 0), 0),
    costComplete: reached.every((step) => step.costUsd !== null),
    minutes: reached.reduce((sum, step) => sum + step.minutes, 0),
  };
}

export function formatUsage({ tokens, costUsd, costComplete }: RunTotals): string {
  return costComplete ? `${formatTokens(tokens)} · ${formatUsd(costUsd)}` : `${formatTokens(tokens)} tokens`;
}

export function formatStepUsage(step: RunStep): string {
  return step.costUsd === null ? `${formatTokens(step.tokens)} tokens` : `${formatTokens(step.tokens)} · ${formatUsd(step.costUsd)}`;
}

export function formatLimitTime(minutes: number): string {
  return minutes >= 60 && minutes % 60 === 0 ? `${String(minutes / 60)}h` : formatMinutes(minutes);
}

export interface LimitUsage {
  name: 'Tokens' | 'Time';
  used: string;
  max: string;
  pct: number;
}

export function limitUsage(run: Run): LimitUsage[] {
  if (!run.budget) return [];
  const totals = runTotals(run);
  const part = (name: LimitUsage['name'], used: number, max: number, format: (value: number) => string): LimitUsage => ({
    name,
    used: format(used),
    max: format(max),
    pct: Math.round((used / max) * 100),
  });
  return [
    { ...part('Tokens', totals.tokens, run.budget.tokens, formatTokens), max: `${formatTokens(run.budget.tokens)} tokens` },
    part('Time', totals.minutes, run.budget.minutes, formatLimitTime),
  ];
}

export interface TimelineEvent {
  atMin: number;
  kind: RunEvent['kind'] | 'loop';
  label: string;
}

export function runTimeline(run: Run): TimelineEvent[] {
  const loops = run.loops.map((loop, index) => ({
    atMin: loop.atMin,
    kind: 'loop' as const,
    label: `Loop ${String(index + 1)}: ${STAGE_LABELS[loop.from].label} → ${STAGE_LABELS[loop.to].label} · ${loop.reason}`,
  }));
  return [...run.events, ...loops].sort((a, b) => a.atMin - b.atMin);
}

export function askCount(run: Run): number {
  return run.events.filter((event) => event.kind === 'ask').length;
}

export function canFixConflict(pr: PullRequestSummary): boolean {
  return pr.conflict && pr.state === 'open' && pr.unavailableReason === null;
}

export function prProblems(pr: PullRequestSummary): string[] {
  if (pr.state === 'merged') return [];
  return [
    ...(pr.unavailableReason ? [`PR state unavailable: ${pr.unavailableReason}`] : []),
    ...(pr.conflict ? ['Merge conflict with the base branch'] : []),
    ...(pr.unresolvedComments > 0
      ? [`${String(pr.unresolvedComments)} unresolved review ${pr.unresolvedComments === 1 ? 'comment' : 'comments'}`]
      : []),
  ];
}
