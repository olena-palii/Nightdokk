import type { ReactNode } from 'react';
import { formatSpan, isFinished, stateLabel, tokenSum, tokenTotal, whyLine, type Connection } from '@/domain/orchestratorRuns';
import { stepSeconds, whyDetail, type OpenQuestion, type RunDetail, type RunStep } from '@/domain/runDetails';
import { QuestionReplyBox } from '@/features/agent-question/QuestionReplyBox';
import { RunIssueList } from '@/features/run-issue-list/RunIssueList';
import { RunStateBadge } from '@/features/runs-list/RunStateBadge';
import { useRunDetailsStore } from '@/store/runDetails';
import { BackButton, EmptyState, Panel, StageTrack, TagList } from '@/ui';
import { stageItems } from '@/domain/stages';
import { StepApproval } from './StepApproval';
import { useNow } from './useNow';
import { formatTokens } from '@/domain/format';

const when = (value: string | null) => (value === null ? '—' : new Date(value).toLocaleString());

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-style-overline">{label}</dt>
      <dd className="text-style-body">{children}</dd>
    </div>
  );
}

function Overview({ run, offline }: { run: RunDetail; offline: boolean }) {
  const connection = offline ? 'offline' : 'live';
  const now = useNow(run.started_at !== null && run.finished_at === null && !offline);
  const seconds = stepSeconds(run, now);
  const tokens = tokenTotal(run);
  return (
    <Panel padding="md" aria-label="Overview" role="region" className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <RunStateBadge run={run} connection={connection} />
        <span className="text-style-body">{whyDetail(run, whyLine(run, connection))}</span>
      </div>
      <StageTrack items={stageItems(run)} />
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Fact label="Started">{when(run.started_at)}</Fact>
        <Fact label="Finished">{when(run.finished_at)}</Fact>
        <Fact label="Time">{seconds === null ? '—' : formatSpan(seconds)}</Fact>
        <Fact label="Tokens">{tokens === null ? '—' : formatTokens(tokens)}</Fact>
      </dl>
      <TagList tags={run.tags} />
    </Panel>
  );
}

function StepState({ step, run, connection }: { step: RunStep; run: RunDetail; connection: Connection }) {
  const own = { ...run, state: step.state, reason: step.reason };
  return (
    <span className="text-style-caption">
      {stateLabel(own, connection)}
      {step.reason === null ? null : ` · ${whyLine(own, connection)}`}
    </span>
  );
}

function StepEffort({ step, offline }: { step: RunStep; offline: boolean }) {
  const now = useNow(step.started_at !== null && step.finished_at === null && !offline);
  const seconds = stepSeconds(step, now);
  const tokens = tokenSum(step.usage);
  const parts = [
    seconds === null ? null : formatSpan(seconds),
    step.models.length === 0 ? null : step.models.join(', '),
    tokens === 0 ? null : `${formatTokens(tokens)} tokens`,
  ].filter((part) => part !== null);
  return parts.length === 0 ? null : <span className="text-style-caption text-text-muted">{parts.join(' · ')}</span>;
}

function Steps({ steps, run, connection }: { steps: readonly RunStep[]; run: RunDetail; connection: Connection }) {
  return (
    <section aria-label="Steps" className="space-y-2">
      <h2 className="text-style-heading">Steps</h2>
      {steps.length === 0 ? (
        <EmptyState className="py-2">No step has started.</EmptyState>
      ) : (
        <ol className="space-y-1">
          {steps.map((step) => (
            <li key={step.id} className="flex flex-wrap items-baseline gap-2 text-style-body">
              <span className="font-medium">{step.step_id ?? step.title}</span>
              <span className="text-text-muted">{step.agent}</span>
              <StepState step={step} run={run} connection={connection} />
              <StepEffort step={step} offline={connection === 'offline'} />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Question({ run, question }: { run: RunDetail; question: OpenQuestion }) {
  const { answer } = useRunDetailsStore();
  const send = (_target: string, text: string) => answer(question.session_id, question.id, text);
  return (
    <section aria-label="Question">
      <QuestionReplyBox key={question.id} targetId={run.title} question={question.prompt} onReply={send} rows={3} />
    </section>
  );
}

export function RunDetailsPage({ onBack, notFound }: { onBack: () => void; notFound: ReactNode }) {
  const { load } = useRunDetailsStore();
  if (load.phase === 'missing') return notFound;
  if (load.phase === 'loading') return <EmptyState>Loading…</EmptyState>;
  if (load.phase === 'failed') {
    return (
      <div className="space-y-3">
        <BackButton destination="runs" onBack={onBack} />
        <p role="alert" className="text-style-body text-danger-text">
          The run could not be loaded: {load.message}
        </p>
      </div>
    );
  }
  const { run, steps, offline } = load;
  return (
    <div className="space-y-4">
      <BackButton destination="runs" onBack={onBack} />
      <h1 className="text-style-title">{run.title}</h1>
      {offline && !isFinished(run) ? (
        <Panel as="p" role="status" className="bg-surface-muted px-3 py-2 text-style-body">
          No live connection to Nightdokk. This is the last state received.
        </Panel>
      ) : null}
      <Overview run={run} offline={offline} />
      <StepApproval run={run} steps={steps} />
      {run.question === null ? null : <Question run={run} question={run.question} />}
      <Steps steps={steps} run={run} connection={offline ? 'offline' : 'live'} />
      <RunIssueList key={run.id} />
    </div>
  );
}
