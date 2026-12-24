import { runStatus } from '@/domain/format';
import { RUN_STAGE_LABELS } from '@/domain/orchestratorRuns';
import { loopGate, roundSummary, runSignal } from '@/domain/stages';
import type { Run, RunEvent } from '@/domain/types';

interface StoryStep {
  atMin: number;
  phase: string;
  head: string;
  body: string;
}

const EVENT_PHASE: Record<RunEvent['kind'], string> = {
  ask: 'needs_you',
  reply: 'done',
  limit: 'needs_you',
  pr: 'review_ready',
  fail: 'failed',
  cancel: 'cancelled',
};

const EVENT_HEAD: Record<RunEvent['kind'], string> = {
  ask: 'The agent asked you',
  reply: 'You answered',
  limit: 'A limit stopped the run',
  pr: 'Pull request',
  fail: 'Failure',
  cancel: 'Cancelled',
};

function storySteps(run: Run): StoryStep[] {
  const returns = run.loops.map((loop, index) => ({
    atMin: loop.atMin,
    phase: 'needs_you',
    head: `Round ${String(index + 1)} · ${RUN_STAGE_LABELS[loopGate(loop)].label} sent the work back`,
    body: loop.reason,
  }));
  const events = run.events.map((event) => ({
    atMin: event.atMin,
    phase: EVENT_PHASE[event.kind],
    head: EVENT_HEAD[event.kind],
    body: event.label,
  }));
  return [...returns, ...events].sort((a, b) => a.atMin - b.atMin);
}

const clock = (minutes: number) => (minutes < 60 ? `${String(minutes)}m` : `${String(Math.floor(minutes / 60))}h ${String(minutes % 60)}m`);

export function RunStory({ run }: { run: Run }) {
  const round = roundSummary(run);
  const steps = storySteps(run);
  const signal = runSignal(run);
  return (
    <section aria-label="Run story">
      <h3 className="mb-2 text-style-overline">Run story</h3>
      <ol className="run-story">
        <li data-phase="done">
          <time>0m</time>
          <p>
            <strong>You asked</strong>
            <span>{run.title}</span>
          </p>
        </li>
        {steps.map((step, index) => (
          <li key={index} data-phase={step.phase}>
            <time>{clock(step.atMin)}</time>
            <p>
              <strong>{step.head}</strong>
              <span>{step.body}</span>
            </p>
          </li>
        ))}
        <li data-phase={signal.state} data-now>
          <time>now</time>
          <p>
            <strong>
              {round.current > 0 ? `Round ${String(round.current)} of ${String(round.max)} · ` : ''}
              {runStatus(run).label}
            </strong>
            <span>{run.now}</span>
          </p>
        </li>
      </ol>
    </section>
  );
}
