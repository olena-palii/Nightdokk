import { runDay } from '@/domain/runDays';
import { TODAY } from '@/domain/today';
import type { Run } from '@/domain/types';
import { RowTitle } from '@/features/row-list/RowTitle';
import { ProjectLabel } from '@/features/projects/ProjectLabel';
import { useShowsSeveralProjects } from '@/features/projects/useShowsSeveralProjects';
import type { RowActions } from './rowActions';
import { RunTable } from './RunTable';
import {
  DirtyLabel,
  EndReason,
  MergedTime,
  PullRequestLink,
  RunMark,
  RunModelIcon,
  RunReason,
  RunStages,
  RunTimeCost,
  SessionRunLink,
  TaskLink,
} from './runFacts';

export interface RunListProps {
  runs: readonly Run[];
  sessions: boolean;
  days: boolean;
  selectedRunId: string | undefined;
  actions: RowActions;
}

function RunName({ run, actions }: { run: Run; actions: RowActions }) {
  return (
    <div className="run-row-name">
      <span className="run-row-task">
        <TaskLink runId={run.id} />
      </span>
      <RowTitle title={run.title} onSelect={() => actions.onSelect(run.id)} />
      <span className="run-row-pr">
        <PullRequestLink run={run} onOpen={actions.onOpenPr} />
        <SessionRunLink run={run} onOpen={actions.onOpenPr} />
      </span>
      <span className="run-row-dirty">
        <DirtyLabel run={run} onShow={actions.onShowUncommitted} />
      </span>
    </div>
  );
}

export function RunList({ runs, sessions, days, selectedRunId, actions }: RunListProps) {
  const project = useShowsSeveralProjects();
  return (
    <RunTable
      rows={runs}
      nameLabel={sessions ? 'Session' : 'Run'}
      timeLabel="Time · Cost"
      wideStatus={days}
      cells={{
        state: (run) => <RunMark run={run} />,
        id: (run) => run.id,
        name: (run) => <RunName run={run} actions={actions} />,
        status: (run) => (days ? <EndReason run={run} /> : <RunReason run={run} />),
        stage: (run) => <RunStages run={run} />,
        project: project
          ? (run) => (
              <span className="flex">
                <ProjectLabel projectId={run.projectId} />
              </span>
            )
          : undefined,
        ai: (run) => <RunModelIcon run={run} />,
        time: (run) => <RunTimeCost run={run} />,
        merged: days ? (run) => <MergedTime run={run} /> : undefined,
      }}
      days={days ? { dayOf: runDay, today: TODAY } : undefined}
      selectedId={selectedRunId}
      onSelect={actions.onSelect}
    />
  );
}
