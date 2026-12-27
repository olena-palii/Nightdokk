import { useRef, type ReactNode } from 'react';
import { runAgent } from '@/domain/runAgents';
import { groupByDay, runDay } from '@/domain/runDays';
import type { Run } from '@/domain/types';
import { CrewPortrait, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow, cx, focusRing } from '@/ui';
import { DayHead } from '@/features/row-parts/DayHead';
import { LIST_HEAD } from '@/features/row-parts/listHead';
import { ProjectLabel } from '@/features/projects/ProjectLabel';
import { useShowsSeveralProjects } from '@/features/projects/useShowsSeveralProjects';
import { useArrowNavigation, type RowActions } from './rowActions';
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

interface Column {
  id: string;
  label: string;
  width?: string;
  align?: 'right';
  cell: (run: Run) => ReactNode;
}

const HIDDEN_WITHOUT_ROOM = ['id', 'project', 'ai'];

function RunName({ run, actions }: { run: Run; actions: RowActions }) {
  return (
    <div className="run-row-name">
      <span className="run-row-portrait">
        <CrewPortrait member={runAgent(run).name} />
      </span>
      <span className="run-row-task">
        <TaskLink runId={run.id} />
      </span>
      <button
        type="button"
        title={run.title}
        className={cx('run-row-title text-style-body text-heading', focusRing)}
        onClick={(event) => {
          event.stopPropagation();
          actions.onSelect(run.id);
        }}>
        {run.title}
      </button>
      <span className="run-row-pr">
        <PullRequestLink run={run} onOpen={actions.onOpenPr} />
      </span>
      <span className="run-row-dirty">
        <DirtyLabel run={run} onShow={actions.onShowUncommitted} />
      </span>
    </div>
  );
}

function listColumns({ sessions, days, actions }: Pick<RunListProps, 'sessions' | 'days' | 'actions'>, project: boolean): Column[] {
  const columns: (Column | false)[] = [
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

const cellClass = ({ id }: Column) => `run-row-cell-${id}`;

function ListHead({ columns }: { columns: readonly Column[] }) {
  return (
    <>
      <colgroup>
        {columns.map((column) => (
          <col key={column.id} className={cx(column.width, cellClass(column))} />
        ))}
      </colgroup>
      <TableHead sticky className={LIST_HEAD}>
        {columns.map((column) => (
          <TableHeaderCell key={column.id} align={column.align} className={cx('whitespace-nowrap', cellClass(column))}>
            {column.id === 'state' ? <span className="sr-only">State</span> : column.label}
          </TableHeaderCell>
        ))}
      </TableHead>
    </>
  );
}

export function RunList({ runs, selectedRunId, ...shape }: RunListProps) {
  const { days, actions } = shape;
  const containerRef = useRef<HTMLDivElement>(null);
  useArrowNavigation(containerRef, runs, selectedRunId, actions.onSelect);
  const columns = listColumns(shape, useShowsSeveralProjects());
  const hiddenLater = columns.filter(({ id }) => HIDDEN_WITHOUT_ROOM.includes(id)).map(cellClass);
  const row = (run: Run) => (
    <TableRow key={run.id} selected={run.id === selectedRunId} onClick={() => actions.onSelect(run.id)}>
      {columns.map((column) => (
        <TableCell key={column.id} align={column.align} className={cx('align-middle', cellClass(column))}>
          {column.cell(run)}
        </TableCell>
      ))}
    </TableRow>
  );

  return (
    <div ref={containerRef} className="run-list-box">
      <Table className="run-list table-fixed">
        <ListHead columns={columns} />
        {days ? (
          groupByDay(runs, runDay).map(({ day, items }, index) => (
            <TableBody key={day} className="[&>tr:last-child]:border-b [&>tr:last-child]:border-border">
              <DayHead day={day} first={index === 0} columnCount={columns.length} hiddenLater={hiddenLater} />
              {items.map(row)}
            </TableBody>
          ))
        ) : (
          <TableBody>{runs.map(row)}</TableBody>
        )}
      </Table>
    </div>
  );
}
