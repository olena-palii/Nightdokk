import { DefinitionLink } from '@/features/definition-link/DefinitionLink';
import { StepSkills, StepAgent } from './StepSkills';
import {
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleMinus,
  CirclePause,
  CircleX,
  GitPullRequest,
  MessageCircleQuestion,
  Repeat2,
  Reply,
  Timer,
  type LucideIcon,
} from 'lucide-react';
import { formatMinutes, formatStepUsage, formatUsage, runTimeline, runTotals, type TimelineEvent } from '@/domain/format';
import { ModelEffort } from '@/features/agent-identity/AgentIdentity';
import { STAGE_LABELS } from '@/domain/stages';
import { sessionOfStep } from '@/domain/agentSessions';
import { RecordLink } from '@/features/linked-text/LinkedText';
import { type Run, type StepState } from '@/domain/types';
import { EmptyState, InProgressIcon, cx } from '@/ui';

const STEPS: Record<StepState, { icon: LucideIcon; bar: string; text: string }> = {
  done: { icon: CircleCheck, bar: 'chart-good', text: 'text-success-text' },
  running: { icon: InProgressIcon, bar: 'chart-work', text: 'text-accent' },
  waiting: { icon: CirclePause, bar: 'chart-warn', text: 'text-attention-text' },
  failed: { icon: CircleX, bar: 'chart-bad', text: 'text-danger-text' },
  cancelled: { icon: CircleMinus, bar: 'chart-rest', text: 'text-text-muted' },
  pending: { icon: CircleDashed, bar: 'bg-transparent', text: 'text-text-muted' },
};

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

interface StepLook {
  icon: LucideIcon;
  bar: string;
  text: string;
  state: string;
}

function stepLook(run: Run, step: Step): StepLook {
  if (step.state === 'waiting' && run.status.state === 'paused_limit' && !run.archived) {
    return { icon: Timer, bar: 'chart-rest', text: 'text-limit-text', state: 'Waiting for quota' };
  }
  return { ...STEPS[step.state], state: step.state };
}

function StepHeading({ step, look }: { step: Step; look: StepLook }) {
  const { icon: Icon, text, state } = look;
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <span className="inline-flex items-center gap-1.5 text-style-label text-heading">
        <Icon size={15} role="img" aria-label={state} className={cx('shrink-0', text, step.state === 'running' && 'animate-breathe')} />
        {step.stage && <span className="text-text-muted">{STAGE_LABELS[step.stage].label} ·</span>}
        {step.label}
      </span>
      <span className="ml-auto inline-flex items-center gap-1 text-style-caption tabular-nums">
        {step.state === 'pending' ? (
          'Not reached'
        ) : (
          <>
            <strong className="font-semibold text-text">{formatMinutes(step.minutes)}</strong>
            {' · '}
            {formatStepUsage(step)}
          </>
        )}
      </span>
    </div>
  );
}

function StepDetails({ run, step, start, look }: { run: Run; step: Step; start: number; look: StepLook }) {
  const session = sessionOfStep(run, step.id);
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-style-caption tabular-nums">
      <ModelEffort step={step} />
      {step.agent && (
        <span>· {step.state === 'pending' ? <DefinitionLink name={step.agent} /> : <StepAgent name={step.agent} runId={run.id} />}</span>
      )}
      {session && (
        <span>
          · <RecordLink to={{ page: 'run', runId: session, tab: null }}>{session}</RecordLink>
        </span>
      )}
      <span className={cx('ml-auto capitalize', look.text)}>{look.state}</span>
      {step.state !== 'pending' && (
        <>
          <span>
            {formatMinutes(start)} – {formatMinutes(start + step.minutes)}
          </span>
          <span>
            {step.attempts} {step.attempts === 1 ? 'attempt' : 'attempts'}
          </span>
        </>
      )}
    </div>
  );
}

function StepBar({ step, start, look, pct }: { step: Step; start: number; look: StepLook; pct: (minutes: number) => string }) {
  return (
    <div
      className="chart-track relative bar-height-2"
      title={step.state === 'pending' ? 'Not reached' : `${formatMinutes(start)} – ${formatMinutes(start + step.minutes)} · ${look.state}`}>
      {step.minutes > 0 && step.state !== 'pending' && (
        <span className={cx('absolute inset-y-0 min-w-px', look.bar)} style={{ left: pct(start), width: pct(step.minutes) }} />
      )}
      {[25, 50, 75].map((tick) => (
        <span key={tick} className="absolute inset-y-0 border-l border-surface-elevated/80" style={{ left: `${String(tick)}%` }} />
      ))}
    </div>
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
  const pct = (minutes: number) => `${String((minutes / span) * 100)}%`;
  let offset = 0;
  const bars = run.steps.map((step) => {
    const start = offset;
    offset += step.minutes;
    return { step, start };
  });

  return (
    <section aria-label="Step times">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-style-overline">Steps</h3>
        <span className="text-style-caption tabular-nums">
          {formatMinutes(elapsed)} · {formatUsage(totals)}
        </span>
      </div>
      <ul className="space-y-3">
        {bars.map(({ step, start }) => {
          const look = stepLook(run, step);
          return (
            <li key={`${run.id}-${step.id}`} className="space-y-1.5">
              <StepHeading step={step} look={look} />
              <StepDetails run={run} step={step} start={start} look={look} />
              <StepBar step={step} start={start} look={look} pct={pct} />
              <StepSkills run={run} step={step} />
            </li>
          );
        })}
      </ul>
      <div aria-hidden className="relative mt-2 h-4 text-style-caption tabular-nums">
        <span>0m</span>
        {span > 1 && (
          <span className="absolute -translate-x-1/2" style={{ left: pct(Math.round(span / 2)) }}>
            {formatMinutes(Math.round(span / 2))}
          </span>
        )}
        <span className="absolute right-0">{formatMinutes(span)}</span>
      </div>
    </section>
  );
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
