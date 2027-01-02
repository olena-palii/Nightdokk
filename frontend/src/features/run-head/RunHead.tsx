import type { ReactNode } from 'react';
import { standingVerdict } from '@/domain/approvals';
import { runStatus } from '@/domain/format';
import { runCaption } from '@/domain/runReports';
import { runTrouble } from '@/domain/runTrouble';
import { pipelineTrack, roundSummary } from '@/domain/stages';
import { AgentIcon, SpeechBubble, TroubleNote } from '@/ui';
import { fallbackText } from '@/features/fallback/fallbackText';
import { HeadFrame } from './HeadFrame';
import type { Run } from '@/domain/types';
import { DesignOf } from '@/features/design-parts/DesignLinks';
import { ProjectLabel } from '@/features/projects/ProjectLabel';
import { OriginBadge } from '@/features/row-parts/OriginBadge';
import { RecordLink } from '@/features/linked-text/RecordLink';
import { RunBottleneckBadge } from '@/features/task-bottlenecks/BottleneckBadge';
import { PullRequestLink } from '@/features/pull-request-link/PullRequestLink';
import { VerdictNote } from './VerdictNote';

function headNote(run: Run) {
  const fallback = fallbackText(run);
  const verdict = standingVerdict(run);
  if (!verdict && !fallback) return null;
  return (
    <>
      {verdict ? <VerdictNote run={run} /> : null}
      {fallback ? (
        <TroubleNote tone="quiet" label="Fallback">
          {fallback}
        </TroubleNote>
      ) : null}
    </>
  );
}

export function RunHeadBar({ run, actions, level = 2 }: { run: Run; actions: ReactNode; level?: 1 | 2 }) {
  const rounds = run.agentOf ? null : roundSummary(run);
  const round = rounds && rounds.current > 0 ? `Round ${String(rounds.current)} / ${String(rounds.max)} · ` : '';
  return (
    <HeadFrame
      title={run.title}
      level={level}
      actions={actions}
      agent={runCaption(run)}
      meta={
        <>
          <ProjectLabel projectId={run.projectId} />
          <span className="text-style-code text-text-faint">{run.id}</span>
          {run.agentOf && <RecordLink to={{ page: 'run', runId: run.agentOf.runId, tab: null }}>{run.agentOf.runId}</RecordLink>}
          <OriginBadge run={run} />
          <DesignOf runId={run.id} />
          <RunBottleneckBadge runId={run.id} />
          {run.pr ? <PullRequestLink run={run} label={`Pull request #${String(run.pr.number)} on GitHub`} /> : null}
        </>
      }
      progress={{
        text: `${round}${runStatus(run).label}`,
        title: rounds?.description,
        stages: rounds && { items: pipelineTrack(run), commit: run.commits.at(-1)?.sha },
      }}
      trouble={runTrouble(run)}
      now={run.now}
      note={headNote(run)}
    />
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
