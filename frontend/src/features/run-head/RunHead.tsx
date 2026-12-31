import type { ReactNode } from 'react';
import { standingVerdict } from '@/domain/approvals';
import { runStatus } from '@/domain/format';
import { runCaption } from '@/domain/runReports';
import { runTrouble } from '@/domain/runTrouble';
import { pipelineTrack, roundSummary } from '@/domain/stages';
import { AgentIcon, SpeechBubble, StageBar, TroubleNote } from '@/ui';
import type { Run } from '@/domain/types';
import { DesignOf } from '@/features/design-parts/DesignLinks';
import { ProjectLabel } from '@/features/projects/ProjectLabel';
import { OriginBadge } from '@/features/row-parts/OriginBadge';
import { RecordLink } from '@/features/linked-text/LinkedText';
import { RunBottleneckBadge } from '@/features/task-bottlenecks/BottleneckBadge';
import { PullRequestLink } from '@/features/pull-request-link/PullRequestLink';
import { VerdictNote } from './VerdictNote';

function RunProgress({ run }: { run: Run }) {
  const rounds = run.agentOf ? null : roundSummary(run);
  return (
    <div role="group" aria-label="Run status" className="flex min-w-0 flex-[1_1_18rem] flex-wrap items-center gap-x-3 gap-y-1">
      <p className="max-w-full flex-none text-style-overline" title={rounds?.description}>
        {rounds && rounds.current > 0 ? `Round ${String(rounds.current)} / ${String(rounds.max)} · ` : null}
        {runStatus(run).label}
      </p>
      {rounds && (
        <div className="min-w-64 flex-[1_1_16rem]">
          <StageBar items={pipelineTrack(run)} commit={run.commits.at(-1)?.sha} />
        </div>
      )}
    </div>
  );
}

export function RunHeadBar({ run, actions, level = 2 }: { run: Run; actions: ReactNode; level?: 1 | 2 }) {
  const Title = level === 1 ? 'h1' : 'h2';
  const trouble = runTrouble(run);
  return (
    <div className="run-head-bar shrink-0 space-y-1.5 border-b border-divider px-3 py-2">
      <div className="run-head-title flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <Title className="run-head-name min-w-0 flex-[1_1_12rem] truncate text-style-label" title={run.title}>
          {run.title}
        </Title>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">{actions}</div>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
        <div role="group" aria-label="Run agent" className="flex min-w-0 items-center gap-1.5 text-style-caption">
          <span className="text-text-secondary">{runCaption(run)}</span>
        </div>
        <div className="run-meta mt-0!">
          <ProjectLabel projectId={run.projectId} />
          <span className="text-style-code text-text-faint">{run.id}</span>
          {run.agentOf && <RecordLink to={{ page: 'run', runId: run.agentOf.runId, tab: null }}>{run.agentOf.runId}</RecordLink>}
          <OriginBadge run={run} />
          <DesignOf runId={run.id} />
          <RunBottleneckBadge runId={run.id} />
          {run.pr ? <PullRequestLink run={run} label={`Pull request #${String(run.pr.number)} on GitHub`} /> : null}
        </div>
        <RunProgress run={run} />
      </div>
      {trouble ? (
        <TroubleNote tone={trouble.tone} label={trouble.tone === 'danger' ? 'Run failure' : 'What the run waits for'}>
          {trouble.text}
        </TroubleNote>
      ) : standingVerdict(run) ? (
        <VerdictNote run={run} />
      ) : (
        <p title={run.now} className="run-head-now line-clamp-2 text-style-caption text-text-secondary">
          {run.now}
        </p>
      )}
    </div>
  );
}

export function RunAgentCard({ run }: { run: Run }) {
  return (
    <div role="group" aria-label="Agent report" className="flex items-start gap-3">
      <AgentIcon />
      <SpeechBubble large>
        <div className="space-y-1">
          <p className="text-style-label">{runCaption(run)}</p>
          <p className="text-style-body wrap-anywhere text-text">{run.report}</p>
        </div>
      </SpeechBubble>
    </div>
  );
}
