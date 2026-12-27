import { runStatus } from '@/domain/format';
import { runTrouble } from '@/domain/runTrouble';
import { roundSummary, flowStage, pipelineTrack, returnReason } from '@/domain/stages';
import { RUN_STAGE_LABELS } from '@/domain/orchestratorRuns';
import { byPriority } from '@/domain/priority';
import type { Run } from '@/domain/types';
import { PriorityBadge } from '@/features/priority-badge/PriorityBadge';
import { ReturnMark, StageBar, StateMark, TableCell } from '@/ui';

function statusLine(run: Run): string {
  const named = run.status.state === 'paused_limit' || (run.status.state === 'completed' && run.pr?.review === 'awaiting_you');
  return named ? `${runStatus(run).label} · ${run.now}` : run.now;
}

export function FailureNote({ run }: { run: Run }) {
  if (runTrouble(run)?.tone !== 'danger') return null;
  return (
    <p role="note" aria-label="Run failure" className="run-failure">
      {statusLine(run)}
    </p>
  );
}

export function StageProgress({ run }: { run: Run }) {
  const tone = runTrouble(run)?.tone;
  const track = pipelineTrack(run);
  const stage = flowStage(run);
  const message = statusLine(run);
  return (
    <>
      <StageBar items={track} commit={run.commits.at(-1)?.sha} />
      <div className="stage-line" data-phase={track.find((item) => item.id === stage)?.state}>
        <strong>{run.status.state === 'queued' ? 'Queued for work' : RUN_STAGE_LABELS[stage].label}</strong>
        {tone === 'danger' ? (
          <FailureNote run={run} />
        ) : (
          <p title={message} className={tone === 'attention' ? 'line-clamp-2 text-heading' : 'truncate'}>
            {message}
          </p>
        )}
      </div>
    </>
  );
}

export function CurrentStage({ run }: { run: Run }) {
  return (
    <TableCell className="rail-cell">
      <StageProgress run={run} />
    </TableCell>
  );
}

export function RoundsCell({ run }: { run: Run }) {
  const rounds = roundSummary(run);
  const last = run.loops.at(-1);
  return (
    <TableCell className="py-2 align-top text-style-caption tabular-nums whitespace-nowrap">
      {rounds.current > 0 && (
        <span role="img" title={rounds.description} aria-label={rounds.description} className="inline-flex items-baseline gap-1">
          <span className="text-right font-semibold text-text">{rounds.current}</span>
          <span className="text-text-faint">/{rounds.max}</span>
          {rounds.tone === 'success' && (
            <span className="state-color" data-phase="done">
              <StateMark state="done" size={10} />
            </span>
          )}
          {rounds.tone === 'danger' && (
            <span className="state-color" data-phase="failed">
              <StateMark state="failed" size={10} />
            </span>
          )}
        </span>
      )}
      {last && (
        <span className="last-return" data-tone={rounds.tone === 'danger' ? 'danger' : undefined} title={returnReason(last)}>
          <ReturnMark />
          {returnReason(last)}
        </span>
      )}
    </TableCell>
  );
}

export function IssuesCell({ run }: { run: Run }) {
  const open = byPriority(run.findings.filter((issue) => issue.status === 'open'));
  const top = open[0]?.priority;
  return (
    <TableCell className="py-2 align-top">
      <div className="issue-total">
        <span className="sm:sr-only">Open issues </span>
        {open.length}
        {top && <PriorityBadge priority={top} />}
      </div>
    </TableCell>
  );
}
