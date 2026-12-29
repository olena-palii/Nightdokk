import { runAgent } from '@/domain/runAgents';
import { runDay } from '@/domain/runDays';
import type { Run } from '@/domain/types';
import { CrewPortrait, cx } from '@/ui';
import { RowList, type RowColumn } from '@/features/row-list/RowList';
import { RowTitle } from '@/features/row-list/RowTitle';
import { ProjectLabel } from '@/features/projects/ProjectLabel';
import { useShowsSeveralProjects } from '@/features/projects/useShowsSeveralProjects';
import type { RowActions } from './rowActions';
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
      <span className="run-row-portrait">
        <CrewPortrait member={runAgent(run).name} />
      </span>
      <span className="run-row-task">
        <TaskLink runId={run.id} />
      </span>
      <RowTitle title={run.title} onSelect={() => actions.onSelect(run.id)} />
      <span className="run-row-pr">
        <PullRequestLink run={run} onOpen={actions.onOpenPr} />
      </span>
      <span className="run-row-dirty">
        <DirtyLabel run={run} onShow={actions.onShowUncommitted} />
      </span>
    </div>
  );
}

function listColumns({ sessions, days, actions }: Pick<RunListProps, 'sessions' | 'days' | 'actions'>, project: boolean): RowColumn<Run>[] {
  const columns: (RowColumn<Run> | false)[] = [
    { id: 'state', label: 'State', width: 'w-12', cell: (run) => <RunMark run={run} /> },
    {
      id: 'id',
      label: 'ID',
      width: 'w-20',
      cell: (run) => <span className="text-style-code whitespace-nowrap text-text-muted">{run.id}</span>,
    },
    {
      id: 'name',
      label: sessions ? 'Session' : 'Run',
      width: cx('w-[33%]', !project && '@min-[960px]/run-list:w-[42%]'),
      cell: (run) => <RunName run={run} actions={actions} />,
    },
    {
      id: 'status',
      label: 'Status',
      cell: (run) => (days ? <EndReason run={run} /> : <RunReason run={run} />),
    },
    { id: 'stage', label: 'Stage', width: 'w-34', cell: (run) => <RunStages run={run} /> },
    project && {
      id: 'project',
      label: 'Project',
      width: 'w-32',
      cell: (run) => (
        <span className="flex">
          <ProjectLabel projectId={run.projectId} />
        </span>
      ),
    },
    { id: 'ai', label: 'AI', width: 'w-12', cell: (run) => <RunModelIcon run={run} /> },
    { id: 'time', label: 'Time · Cost', width: 'w-36', align: 'right', cell: (run) => <RunTimeCost run={run} /> },
    days && { id: 'merged', label: 'Merged', width: 'w-22', align: 'right', cell: (run) => <MergedTime run={run} /> },
  ];
  return columns.filter((column) => column !== false);
}

export function RunList({ runs, selectedRunId, ...shape }: RunListProps) {
  const columns = listColumns(shape, useShowsSeveralProjects());
  return (
    <RowList
      rows={runs}
      columns={columns}
      dayOf={shape.days ? runDay : undefined}
      selectedId={selectedRunId}
      onSelect={shape.actions.onSelect}
    />
  );
}
