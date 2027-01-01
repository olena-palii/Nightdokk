import { runIdsOf } from '@/domain/tasks';
import { ownerMove } from '@/domain/ownerMove';
import { pipelineTrack, reviewStatus, roundSummary, runSignal, stageName } from '@/domain/stages';
import { formatElapsed, formatSpan, formatTokens, formatUsd, hasUncommittedChanges, runStatus, runTotals } from '@/domain/format';
import { runProvider, type Run } from '@/domain/types';
import { modelEffortText } from '@/features/agent-identity/AgentIdentity';
import { ProviderIcon } from '@/features/ai-limits/ProviderLabel';
import { useBoardsStore } from '@/store/boards';
import { useManagersStore } from '@/store/managers';
import { Badge } from '@/ui';
import { PullRequestMark, pullRequestLabel } from '@/features/row-parts/PullRequestState';
import { finishClock } from '@/domain/runDays';
import { RowLink } from '@/features/row-parts/RowLink';
import { TaskKeyLink } from '@/features/row-parts/rowLinks';
import { StateIcon } from '@/features/row-parts/StateIcon';
import { StagesCell, StatusText, TimeText } from './rowCells';

export function RunMark({ run }: { run: Run }) {
  return <StateIcon {...runSignal(run)} />;
}

function reasonVerb(run: Run): string | null {
  const { state } = run.status;
  if (state === 'waiting_input') return ownerMove(run)?.label ?? null;
  if (state === 'paused_limit') return runStatus(run).label;
  if (state === 'running') return stageName(run);
  return run.pr?.review === 'awaiting_you' ? reviewStatus(run.pr).label : null;
}

export function RunReason({ run }: { run: Run }) {
  return <StatusText lead={reasonVerb(run)} text={run.now} failed={run.status.state === 'failed'} />;
}

function ApprovedBy({ run }: { run: Run }) {
  const { managers } = useManagersStore();
  const managerId = run.verdict?.decision === 'approved' ? run.verdict.managerId : null;
  const who = managers.find(({ id }) => id === managerId)?.name ?? 'you';
  return <span className="block text-style-caption wrap-anywhere">{`Approved by ${who}`}</span>;
}

export function EndReason({ run }: { run: Run }) {
  if (run.status.state === 'completed') {
    return run.pr?.state === 'merged' ? <ApprovedBy run={run} /> : <StatusText lead={null} text="Done" />;
  }
  const { label } = runSignal(run);
  const saysState = !run.now || run.now.startsWith(label);
  return <StatusText lead={saysState ? null : label} text={run.now || label} />;
}

export function MergedTime({ run }: { run: Run }) {
  if (run.pr?.state !== 'merged') return null;
  return <span className="text-style-caption whitespace-nowrap">{finishClock(run)}</span>;
}

export function RunModelIcon({ run }: { run: Run }) {
  const text = modelEffortText(run);
  return (
    <span role="img" aria-label={text} title={text} className="flex">
      <ProviderIcon provider={runProvider(run)} />
    </span>
  );
}

export function RunStages({ run }: { run: Run }) {
  if (run.agentOf) return null;
  const { current, max, description } = roundSummary(run);
  return (
    <StagesCell
      items={pipelineTrack(run)}
      commit={run.commits.at(-1)?.sha}
      rounds={{ text: `${String(current)}/${String(max)}`, description }}
    />
  );
}

export function RunTimeCost({ run }: { run: Run }) {
  const { costComplete, costUsd, tokens } = runTotals(run);
  const time = formatSpan(run.elapsedSec);
  const usage = `${formatTokens(tokens)} tokens`;
  if (run.agentOf && !run.steps.length) return <span className="text-style-caption whitespace-nowrap">{time}</span>;
  return (
    <TimeText
      time={time}
      usage={costComplete ? formatUsd(costUsd) : formatTokens(tokens)}
      title={`${formatElapsed(run.elapsedSec)}, ${usage}`}
    />
  );
}

export function TaskLink({ runId }: { runId: string }) {
  const task = useBoardsStore().tickets.find((item) => runIdsOf(item).includes(runId));
  return task ? <TaskKeyLink taskId={task.id} /> : null;
}

export function PullRequestLink({ run, onOpen }: { run: Run; onOpen: (runId: string) => void }) {
  if (!run.pr) return null;
  const { number, state } = run.pr;
  return (
    <RowLink title={`Pull request #${String(number)}: ${pullRequestLabel(state)}`} onClick={() => onOpen(run.id)}>
      <PullRequestMark state={state}>{`#${String(number)}`}</PullRequestMark>
    </RowLink>
  );
}

export function SessionRunLink({ run, onOpen }: { run: Run; onOpen: (runId: string) => void }) {
  if (!run.agentOf) return null;
  const { runId } = run.agentOf;
  return (
    <RowLink title={`Open ${runId}`} onClick={() => onOpen(runId)}>
      <span className="text-style-code whitespace-nowrap">{runId}</span>
    </RowLink>
  );
}

export function DirtyLabel({ run, onShow }: { run: Run; onShow: (runId: string) => void }) {
  if (!hasUncommittedChanges(run)) return null;
  return (
    <RowLink title="Show uncommitted changes" onClick={() => onShow(run.id)}>
      <Badge tone="quiet">Dirty</Badge>
    </RowLink>
  );
}
