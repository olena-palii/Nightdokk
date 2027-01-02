import { DefinitionLink } from '@/features/definition-link/DefinitionLink';
import { StepSkills, StepAgent } from './StepSkills';
import { CircleAlert, CircleMinus, GitPullRequest, MessageCircleQuestion, Repeat2, Reply, Timer, type LucideIcon } from 'lucide-react';
import { formatMinutes, formatStepUsage, formatUsage, runTimeline, runTotals, type TimelineEvent } from '@/domain/format';
import { ModelEffort } from '@/features/agent-identity/AgentIdentity';
import { STAGE_LABELS } from '@/domain/stages';
import { sessionOfStep } from '@/domain/agentSessions';
import { RecordLink } from '@/features/linked-text/RecordLink';
import { runModels, type Run } from '@/domain/types';
import { EmptyState, cx } from '@/ui';
import { lookOf, quotaLook, StepsChart, type ChartStep, type StepLook } from './StepsChart';

const EVENTS: Record<TimelineEvent['kind'], { icon: LucideIcon; color: string }> = {
  ask: { icon: MessageCircleQuestion, color: 'bg-attention-soft text-attention-text' },
  reply: { icon: Reply, color: 'bg-review-soft text-review-text' },
  loop: { icon: Repeat2, color: 'bg-surface-subtle text-text-secondary' },
  limit: { icon: Timer, color: 'bg-limit-soft text-limit-text' },
  pr: { icon: GitPullRequest, color: 'bg-success-soft text-success-text' },
  cancel: { icon: CircleMinus, color: 'bg-surface-subtle text-text-muted' },
  fail: { icon: CircleAlert, color: 'bg-danger-soft text-danger-text' },
};

export function RunTimeline({ run }: { run: Run }) {
  return (
    <div className="space-y-5 divide-y divide-divider">
      <RunSteps run={run} />
      <TimelineEvents run={run} />
    </div>
  );
}

type Step = Run['steps'][number];

const CUT_OFF_LIMITS = { rounds: 'round', tokens: 'token', time: 'time' } as const;

function stepLook(run: Run, step: Step): StepLook {
  if (step.state === 'waiting' && run.status.state === 'paused_limit' && !run.archived) {
    return quotaLook;
  }
  return lookOf(step.state);
}

function StepFacts({ run, step }: { run: Run; step: Step }) {
  const session = sessionOfStep(run, step.id);
  return (
    <>
      <ModelEffort step={step} />
      {step.fallbackFor && <span>· fallback for {runModels[step.fallbackFor].name}</span>}
      {step.cutOff && <span>· cut off at its {CUT_OFF_LIMITS[step.cutOff]} limit</span>}
      {step.agent && (
        <span>· {step.state === 'pending' ? <DefinitionLink name={step.agent} /> : <StepAgent name={step.agent} runId={run.id} />}</span>
      )}
      {session && (
        <span>
          · <RecordLink to={{ page: 'run', runId: session, tab: null }}>{session}</RecordLink>
        </span>
      )}
    </>
  );
}

function NoSteps({ run }: { run: Run }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 text-style-caption">
        <ModelEffort step={run} />
      </div>
      <EmptyState>No steps recorded yet.</EmptyState>
    </div>
  );
}

function RunSteps({ run }: { run: Run }) {
  if (!run.steps.length) return <NoSteps run={run} />;

  const events = runTimeline(run);
  const totals = runTotals(run);
  const elapsed = Math.floor(run.elapsedSec / 60);
  const span = Math.max(
    1,
    elapsed,
    run.steps.reduce((sum, step) => sum + step.minutes, 0),
    ...events.map((event) => event.atMin),
  );
  let offset = 0;
  const steps = run.steps.map((step): ChartStep => {
    const start = offset;
    offset += step.minutes;
    return {
      id: `${run.id}-${step.id}`,
      stage: step.stage && STAGE_LABELS[step.stage].label,
      label: step.label,
      look: stepLook(run, step),
      working: step.state === 'running',
      reached: step.state !== 'pending',
      start,
      minutes: step.minutes,
      usage: formatStepUsage(step),
      facts: <StepFacts run={run} step={step} />,
      attempts: step.attempts,
      below: <StepSkills run={run} step={step} />,
    };
  });

  return <StepsChart steps={steps} span={span} total={`${formatMinutes(elapsed)} · ${formatUsage(totals)}`} />;
}

function TimelineEvents({ run }: { run: Run }) {
  const events = runTimeline(run);
  return (
    <section aria-label="Timeline events">
      <h3 className="mb-3 text-style-overline">Events</h3>
      {events.length === 0 ? (
        <p className="text-style-caption">No questions, loops, or limits so far.</p>
      ) : (
        <ol>
          {events.map((event, index) => {
            const { icon: Icon, color } = EVENTS[event.kind];
            return (
              <li key={index} className="group flex gap-2.5">
                <span className="w-14 shrink-0 pt-1 text-right text-style-caption tabular-nums">{formatMinutes(event.atMin)}</span>
                <span aria-hidden className="flex flex-col items-center">
                  <span className={cx('grid size-6 place-items-center rounded-stage', color)}>
                    <Icon size={14} />
                  </span>
                  <span className="my-1 w-px flex-1 bg-border-strong group-last:hidden" />
                </span>
                <span
                  className={cx(
                    'min-w-0 pt-0.5 pb-4 text-style-body [overflow-wrap:anywhere] group-last:pb-0',
                    event.kind === 'fail' && 'font-semibold text-danger-text',
                  )}>
                  {event.label}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
