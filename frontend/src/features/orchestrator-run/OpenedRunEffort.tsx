import { formatElapsed, formatTokens } from '@/domain/format';
import { secondsSoFar, tokensOf, workLabel } from '@/domain/listedRuns';
import { STATE_LABEL } from '@/domain/orchestratorRuns';
import type { RunDetail, RunStep } from '@/domain/runDetails';
import { STEP_STATE, stepTime } from '@/domain/stepTimes';
import { Fact } from '@/features/agents/Fact';
import { OpenedRunLoad } from '@/features/run-load/OpenedRunLoad';
import { lookOf, quotaLook, StepsChart, type ChartStep } from '@/features/run-timeline/StepsChart';
import { EmptyState, useNow } from '@/ui';

function lookOfStep({ reason }: RunStep, state: RunStep['state']) {
  return reason?.kind === 'usage_limit' && state !== 'cancelled' ? quotaLook : lookOf(STEP_STATE[state], STATE_LABEL[state]);
}

const endOf = ({ reason, finished_at }: RunDetail) => (reason?.kind === 'cancelling' ? null : finished_at);
const endedState = (run: RunDetail, step: RunStep): RunStep['state'] =>
  endOf(run) !== null && step.finished_at === null ? 'cancelled' : step.state;

function StepFacts({ step }: { step: RunStep }) {
  return <span>{[step.agent, ...step.models].join(' · ')}</span>;
}

function chartStep(run: RunDetail, step: RunStep, { label, now }: { label: string; now: number }): ChartStep {
  const time = stepTime({ ...run, finished_at: endOf(run) }, step, now);
  const tokens = tokensOf(step);
  const state = endedState(run, step);
  return {
    id: step.id,
    label,
    look: lookOfStep(step, state),
    working: STEP_STATE[state] === 'running',
    reached: time !== null,
    start: time?.start ?? 0,
    minutes: time?.minutes ?? 0,
    usage: tokens === 0 ? null : `${formatTokens(tokens)} tokens`,
    facts: <StepFacts step={step} />,
    below: step.reason && 'error' in step.reason && step.reason.error && (
      <p className="text-style-caption [overflow-wrap:anywhere] text-danger-text">{step.reason.error}</p>
    ),
  };
}

export function OpenedRunEffort({ run, steps }: { run: RunDetail; steps: readonly RunStep[] }) {
  const now = useNow();
  const seconds = secondsSoFar(run, now);
  const elapsed = seconds === null ? '–' : formatElapsed(seconds);
  const tokens = formatTokens(tokensOf(run));
  const rows = steps.map((step, index) => chartStep(run, step, { label: workLabel(steps, index), now }));
  const span = Math.max(1, Math.floor((seconds ?? 0) / 60), ...rows.map(({ start, minutes }) => start + minutes));
  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
        <Fact label="Elapsed">{elapsed}</Fact>
        <Fact label="Tokens">{tokens}</Fact>
      </dl>
      <OpenedRunLoad steps={steps} />
      {rows.length > 0 ? (
        <StepsChart steps={rows} span={span} total={`${elapsed} · ${tokens} tokens`} />
      ) : (
        <EmptyState>No steps recorded yet.</EmptyState>
      )}
    </div>
  );
}
