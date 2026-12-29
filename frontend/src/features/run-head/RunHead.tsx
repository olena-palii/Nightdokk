import type { ReactNode } from 'react';
import { runStatus } from '@/domain/format';
import { runAgent, runAgentCaption } from '@/domain/runAgents';
import { runTrouble } from '@/domain/runTrouble';
import { pipelineTrack, roundSummary } from '@/domain/stages';
import { CrewPortrait, StageBar, TroubleNote } from '@/ui';
import type { Run } from '@/domain/types';
import { DesignOf } from '@/features/design-parts/DesignLinks';
import { ProjectLabel } from '@/features/projects/ProjectLabel';
import { OriginBadge } from '@/features/row-parts/OriginBadge';
import { RunBottleneckBadge } from '@/features/task-bottlenecks/BottleneckBadge';
import { PullRequestLink } from '@/features/pull-request-link/PullRequestLink';

export function RunHeadBar({ run, actions, level = 2 }: { run: Run; actions: ReactNode; level?: 1 | 2 }) {
  const Title = level === 1 ? 'h1' : 'h2';
  const agent = runAgent(run);
  const rounds = roundSummary(run);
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
        <div data-member={agent.name} role="group" aria-label="Run agent" className="flex min-w-0 items-center gap-1.5 text-style-caption">
          <CrewPortrait member={agent.name} />
          <span className="text-text-secondary">{runAgentCaption(run)}</span>
        </div>
        <div className="run-meta mt-0!">
          <ProjectLabel projectId={run.projectId} />
          <span className="text-style-code text-text-faint">{run.id}</span>
          <OriginBadge run={run} />
          <DesignOf runId={run.id} />
          <RunBottleneckBadge runId={run.id} />
          {run.pr ? <PullRequestLink run={run} label={`Pull request #${String(run.pr.number)} on GitHub`} /> : null}
        </div>
        <div role="group" aria-label="Run status" className="flex min-w-0 flex-[1_1_18rem] flex-wrap items-center gap-x-3 gap-y-1">
          <p className="max-w-full flex-none text-style-overline" title={rounds.description}>
            {rounds.current > 0 ? `Round ${String(rounds.current)} / ${String(rounds.max)} · ` : null}
            {runStatus(run).label}
          </p>
          <div className="min-w-64 flex-[1_1_16rem]">
            <StageBar items={pipelineTrack(run)} commit={run.commits.at(-1)?.sha} />
          </div>
        </div>
      </div>
      {trouble ? (
        <TroubleNote tone={trouble.tone} label={trouble.tone === 'danger' ? 'Run failure' : 'What the run waits for'}>
          {trouble.text}
        </TroubleNote>
      ) : (
        <p title={run.now} className="run-head-now line-clamp-2 text-style-caption text-text-secondary">
          {run.now}
        </p>
      )}
    </div>
  );
}

export function RunAgentCard({ run }: { run: Run }) {
  const agent = runAgent(run);
  return (
    <div data-member={agent.name} role="group" aria-label="Agent report" className="flex items-start gap-4">
      <span className="agent-portrait-large shrink-0">
        <CrewPortrait member={agent.name} />
      </span>
      <div className="min-w-0 space-y-1">
        <p className="text-style-label">{runAgentCaption(run)}</p>
        <p className="text-style-body text-text-secondary">{run.report}</p>
      </div>
    </div>
  );
}
