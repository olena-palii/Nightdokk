import { runStartDays, type HistoryEntry } from '@/domain/history';
import { dayBefore } from '@/domain/today';
import { runAverages, type RunAverages } from '@/domain/usage';
import { readFocusMetric } from '@/domain/experiment';
import {
  coreFocusMetrics,
  type AgentTelemetry,
  type CoreFocusMetric,
  type ExperimentRecord,
  type FocusMetric,
  type IssueRecord,
  type Run,
  type SkillInvocations,
} from '@/domain/types';
import { DEFAULT_FOCUS_METRICS, focusMetricLabel } from '@/features/experiment-options/experimentStatus';
import { daysBefore } from '@/features/week-bars/WeekBars';

export interface MetricDelta {
  key: FocusMetric;
  label: string;
  before: string;
  after: string;
  deltaText: string;
  direction: 'better' | 'worse' | 'neutral';
}

export interface ExperimentImpact {
  sampleBefore: number;
  sampleAfter: number;
  deltas: MetricDelta[];
  sideEffects: string[];
  emptyNote?: string;
}

interface TelemetrySources {
  agentTelemetry: AgentTelemetry;
  skillInvocations: SkillInvocations;
}

interface SplitStats extends RunAverages {
  avgEvents: number;
  avgErrors: number;
}

function splitRuns(runs: readonly Run[], startDate: string, startDay: (runId: string) => string): { before: Run[]; after: Run[] } {
  return {
    before: runs.filter((run) => startDay(run.id) < startDate),
    after: runs.filter((run) => startDay(run.id) >= startDate),
  };
}

function runTelemetryCounts(run: Run, telemetry: TelemetrySources): { events: number; errors: number } {
  const agents = Object.values(telemetry.agentTelemetry[run.id] ?? {});
  const skills = Object.values(telemetry.skillInvocations[run.id] ?? {}).flat();
  if (agents.length === 0 && skills.length === 0) {
    return {
      events: run.steps.reduce((sum, step) => sum + step.attempts, 0),
      errors: run.steps.filter((step) => step.state === 'failed').length,
    };
  }
  const agentEvents = agents.reduce((sum, [, events]) => sum + events, 0);
  const agentErrors = agents.reduce((sum, [, , errors]) => sum + errors, 0);
  const skillEvents = skills.reduce((sum, inv) => sum + inv.events, 0);
  const skillErrors = skills.reduce((sum, inv) => sum + inv.errors, 0);
  return { events: agentEvents + skillEvents, errors: agentErrors + skillErrors };
}

function summarizeSplit(runs: readonly Run[], telemetry: TelemetrySources): SplitStats {
  const counts = runs.map((run) => runTelemetryCounts(run, telemetry));
  const perRun = (total: number) => Number((total / runs.length).toFixed(1));
  return {
    ...runAverages(runs),
    avgEvents: perRun(counts.reduce((sum, item) => sum + item.events, 0)),
    avgErrors: perRun(counts.reduce((sum, item) => sum + item.errors, 0)),
  };
}

function pctDelta(before: number, after: number, lowerIsBetter: boolean): { text: string; direction: MetricDelta['direction'] } {
  if (before === 0 && after === 0) return { text: 'no change', direction: 'neutral' };
  if (before === 0) return { text: `+${String(after)}`, direction: lowerIsBetter ? 'worse' : 'better' };
  const pct = Math.round(((after - before) / before) * 100);
  if (Math.abs(pct) < 3) return { text: 'no change', direction: 'neutral' };
  const sign = pct > 0 ? '+' : '';
  const isBetter = lowerIsBetter ? pct < 0 : pct > 0;
  return { text: `${sign}${String(pct)}%`, direction: isBetter ? 'better' : 'worse' };
}

function numericDelta(key: FocusMetric, before: number, after: number, format: (value: number) => string = String): MetricDelta {
  const change = pctDelta(before, after, true);
  return {
    key,
    label: focusMetricLabel(key),
    before: format(before),
    after: format(after),
    deltaText: change.text,
    direction: change.direction,
  };
}

function issueDelta(key: FocusMetric, issues: readonly IssueRecord[], startDate: string, tag?: string): MetricDelta {
  const matching = tag ? issues.filter((issue) => issue.tags.includes(tag)) : issues;
  const windowStart = dayBefore(daysBefore(startDate), startDate);
  const before = matching.filter((issue) => issue.date > windowStart && issue.date <= startDate).length;
  const after = matching.filter((issue) => issue.date > startDate).length;
  return numericDelta(key, before, after);
}

function completionDelta(before: number, after: number): MetricDelta {
  const diff = after - before;
  const deltaText = diff === 0 ? 'no change' : `${diff > 0 ? '+' : ''}${String(diff)}pp`;
  const direction = diff > 0 ? 'better' : diff < 0 ? 'worse' : 'neutral';
  return {
    key: 'completion_rate',
    label: focusMetricLabel('completion_rate'),
    before: `${String(before)}%`,
    after: `${String(after)}%`,
    deltaText,
    direction,
  };
}

const RUN_METRIC_BUILDERS: Record<Exclude<CoreFocusMetric, 'issues_all'>, (b: SplitStats, a: SplitStats) => MetricDelta> = {
  avg_tokens: (b, a) => numericDelta('avg_tokens', b.avgTokens, a.avgTokens, (v) => `${String(Math.round(v / 1000))}k`),
  avg_rounds: (b, a) => numericDelta('avg_rounds', b.avgRounds, a.avgRounds),
  avg_duration: (b, a) => numericDelta('avg_duration', b.avgMinutes, a.avgMinutes, (v) => `${String(v)}m`),
  completion_rate: (b, a) => completionDelta(b.completionRate, a.completionRate),
  review_rejections: (b, a) => numericDelta('review_rejections', b.avgReviewRejections, a.avgReviewRejections),
  events: (b, a) => numericDelta('events', b.avgEvents, a.avgEvents),
  errors: (b, a) => numericDelta('errors', b.avgErrors, a.avgErrors),
};

function resolveMetricDelta(
  metric: FocusMetric,
  issues: readonly IssueRecord[],
  startDate: string,
  splits: { b: SplitStats; a: SplitStats } | null,
): MetricDelta | null {
  const read = readFocusMetric(metric);
  if (read.kind === 'issue') return issueDelta(metric, issues, startDate, read.tag);
  if (read.metric === 'issues_all') return issueDelta(metric, issues, startDate);
  return splits ? RUN_METRIC_BUILDERS[read.metric](splits.b, splits.a) : null;
}

function buildSideEffects(
  focusMetrics: readonly FocusMetric[],
  issues: readonly IssueRecord[],
  startDate: string,
  splits: { b: SplitStats; a: SplitStats } | null,
): string[] {
  const focusSet = new Set<string>(focusMetrics);
  const effects: string[] = [];
  for (const metric of coreFocusMetrics) {
    if (focusSet.has(metric)) continue;
    if (metric === 'issues_all' && issues.length === 0) continue;
    const item = resolveMetricDelta(metric, issues, startDate, splits);
    if (!item || item.direction === 'neutral') continue;
    const verb = item.direction === 'better' ? 'improved' : 'regressed';
    effects.push(`${item.label} ${verb} (${item.before} → ${item.after}, ${item.deltaText}).`);
  }
  return effects;
}

export function computeExperimentImpact(input: {
  exp: ExperimentRecord;
  runs: readonly Run[];
  issues: readonly IssueRecord[];
  history: readonly HistoryEntry[];
  agentTelemetry: AgentTelemetry;
  skillInvocations: SkillInvocations;
}): ExperimentImpact {
  const { exp, runs, issues, history, agentTelemetry, skillInvocations } = input;
  if (exp.status === 'scheduled') {
    return { sampleBefore: runs.length, sampleAfter: 0, deltas: [], sideEffects: [], emptyNote: 'Experiment has not started yet.' };
  }

  const focusMetrics = exp.focusMetrics?.length ? exp.focusMetrics : DEFAULT_FOCUS_METRICS;
  const startDate = exp.startAt.slice(0, 10);
  const { before, after } = splitRuns(runs, startDate, runStartDays(history));
  const telemetry = { agentTelemetry, skillInvocations };
  const splits =
    before.length > 0 && after.length > 0 ? { b: summarizeSplit(before, telemetry), a: summarizeSplit(after, telemetry) } : null;

  const deltas = focusMetrics
    .map((metric) => resolveMetricDelta(metric, issues, startDate, splits))
    .filter((item): item is MetricDelta => item !== null);

  if (deltas.length === 0) {
    return {
      sampleBefore: before.length,
      sampleAfter: after.length,
      deltas: [],
      sideEffects: [],
      emptyNote: 'Need runs from both before and after the start to compare.',
    };
  }

  return {
    sampleBefore: before.length,
    sampleAfter: after.length,
    deltas,
    sideEffects: buildSideEffects(focusMetrics, issues, startDate, splits),
  };
}
