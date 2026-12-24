import { TODAY } from '@/domain/today';
import type { ExperimentRecord } from '@/domain/types';
import type { ExperimentImpact, MetricDelta } from '@/features/experiment-impact/experimentImpact';
import { daysBefore } from '@/features/week-bars/WeekBars';
import type { StatusTone } from '@/ui';

export type VerdictKind = 'helped' | 'worse' | 'mixed' | 'no-change' | 'too-early' | 'no-baseline' | 'not-started' | 'stopped';

export interface ExperimentVerdict {
  kind: VerdictKind;
  label: string;
  tone: StatusTone;
  sentence: string;
  ownerCall: string | null;
}

const MIN_DAYS = 3;

const VERDICT_LOOK: Record<VerdictKind, { label: string; tone: StatusTone }> = {
  helped: { label: 'Helped', tone: 'done' },
  worse: { label: 'Got worse', tone: 'danger' },
  mixed: { label: 'Mixed', tone: 'attention' },
  'no-change': { label: 'No change', tone: 'quiet' },
  'too-early': { label: 'Too early', tone: 'run' },
  'no-baseline': { label: 'Nothing to compare', tone: 'quiet' },
  'not-started': { label: 'Not started', tone: 'quiet' },
  stopped: { label: 'Stopped', tone: 'quiet' },
};

function cameBackText(cameBack: number): string {
  return `${String(cameBack)} came back`;
}

function measuredDays(exp: ExperimentRecord): number {
  const start = exp.startAt.slice(0, 10);
  return daysBefore(start, exp.endAt ? exp.endAt.slice(0, 10) : TODAY);
}

function describe(item: MetricDelta): string {
  return `${item.label} went from ${item.before} to ${item.after}`;
}

function moved(impact: ExperimentImpact, direction: MetricDelta['direction'], from = 0): MetricDelta[] {
  return impact.deltas.slice(from).filter((item) => item.direction === direction);
}

function settledKind(impact: ExperimentImpact): VerdictKind {
  const main = impact.deltas[0];
  if (!main) return 'no-baseline';
  if (main.direction === 'better') return 'helped';
  if (main.direction === 'worse') return 'worse';
  if (moved(impact, 'worse').length > 0) return moved(impact, 'better').length > 0 ? 'mixed' : 'worse';
  return moved(impact, 'better').length > 0 ? 'helped' : 'no-change';
}

function inWaitingPeriod(exp: ExperimentRecord): boolean {
  return exp.status === 'active' && measuredDays(exp) < MIN_DAYS;
}

export function sinceText(exp: ExperimentRecord, cameBack: number): { text: string; alert: boolean } {
  const waiting = inWaitingPeriod(exp);
  if (cameBack > 0)
    return waiting ? { text: `Too early · ${cameBackText(cameBack)}`, alert: false } : { text: cameBackText(cameBack), alert: true };
  const days = daysBefore(exp.startAt.slice(0, 10), TODAY);
  return { text: waiting ? `Too early · day ${String(days)}` : `None came back · ${String(days)} days`, alert: false };
}

function kindOf(exp: ExperimentRecord, impact: ExperimentImpact): VerdictKind {
  if (exp.status === 'scheduled') return 'not-started';
  if (exp.status === 'canceled') return 'stopped';
  if (inWaitingPeriod(exp)) return 'too-early';
  return settledKind(impact);
}

function list(items: readonly MetricDelta[]): string {
  return items.map(describe).join(', ');
}

function mainSentence(impact: ExperimentImpact, other: MetricDelta['direction'], joiner: string): string {
  const main = impact.deltas[0];
  if (!main || main.direction === 'neutral') return `${list([...moved(impact, 'better'), ...moved(impact, 'worse')])}.`;
  const rest = moved(impact, other, 1);
  return rest.length > 0 ? `${describe(main)}. ${joiner} ${list(rest)}.` : `${describe(main)}.`;
}

function soFar(impact: ExperimentImpact): string {
  const first = [...moved(impact, 'worse'), ...moved(impact, 'better')][0];
  return first ? ` So far ${describe(first)}.` : '';
}

function sentenceOf(kind: VerdictKind, exp: ExperimentRecord, impact: ExperimentImpact): string {
  const days = measuredDays(exp);
  switch (kind) {
    case 'not-started':
      return `Starts ${exp.startAt.replace('T', ' ')}. Nothing is measured yet.`;
    case 'stopped':
      return `Stopped after ${String(days)} days. No verdict was reached.`;
    case 'too-early':
      return `Day ${String(days)} of measuring, read the numbers after day ${String(MIN_DAYS)}.${soFar(impact)}`;
    case 'no-baseline':
      return 'No runs or issues from before the start, so there is no before to compare with.';
    case 'no-change':
      return `No watched metric moved in ${String(days)} days.`;
    case 'helped':
      return mainSentence(impact, 'worse', 'The price:');
    case 'worse':
      return mainSentence(impact, 'better', 'On the good side:');
    case 'mixed':
      return `${list(moved(impact, 'better'))}, but ${list(moved(impact, 'worse'))}.`;
  }
}

const OWNER_CALLS: Partial<Record<ExperimentRecord['status'], { text: string; agrees: readonly VerdictKind[] }>> = {
  success: { text: 'You closed it as a success', agrees: ['helped'] },
  failed: { text: 'You closed it as failed', agrees: ['worse', 'mixed'] },
};

function ownerCallOf(exp: ExperimentRecord, kind: VerdictKind): string | null {
  const call = OWNER_CALLS[exp.status];
  if (!call) return null;
  return call.agrees.includes(kind) ? `${call.text}. The numbers agree.` : `${call.text}. The numbers here do not show it.`;
}

export function experimentVerdict(exp: ExperimentRecord, impact: ExperimentImpact, cameBack: number): ExperimentVerdict {
  const kind = kindOf(exp, impact);
  const look = VERDICT_LOOK[kind];
  const label = kind === 'too-early' && cameBack > 0 ? `${look.label} · ${cameBackText(cameBack)}` : look.label;
  return { kind, tone: look.tone, label, sentence: sentenceOf(kind, exp, impact), ownerCall: ownerCallOf(exp, kind) };
}
