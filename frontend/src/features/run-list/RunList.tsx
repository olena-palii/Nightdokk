import { useRef, type ReactNode } from 'react';
import { runAgent } from '@/domain/runAgents';
import type { Run } from '@/domain/types';
import { CrewPortrait, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow, cx, focusRing } from '@/ui';
import { LIST_HEAD } from '@/features/row-parts/listHead';
import { RepositoryLink, useShowsSeveralProjects } from '@/features/row-parts/RepositoryLink';
import { useArrowNavigation, type RowActions } from './rowActions';
import { dayHeading, groupByDay } from './runDayGroups';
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

const HIDDEN_WITHOUT_ROOM = ['id', 'repository', 'ai'];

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

function listColumns({ sessions, days, actions }: Pick<RunListProps, 'sessions' | 'days' | 'actions'>, repository: boolean): Column[] {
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
      width: repository ? 'w-[33%]' : 'w-[42%]',
      cell: (run) => <RunName run={run} actions={actions} />,
    },
    {
      id: 'why',
      label: sessions && !days ? 'Activity' : 'Why',
      cell: (run) => (days ? <EndReason run={run} /> : <RunReason run={run} />),
    },
    { id: 'stage', label: 'Stage', width: 'w-34', cell: (run) => <RunStages run={run} /> },
    repository && { id: 'repository', label: 'Repository', width: 'w-30', cell: (run) => <RepositoryLink projectId={run.projectId} /> },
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

function DayHead({ day, columns, first }: { day: string; columns: readonly Column[]; first: boolean }) {
  const { name, date } = dayHeading(day);
  const hiddenLater = columns.filter(({ id }) => HIDDEN_WITHOUT_ROOM.includes(id));
  return (
    <tr className="run-day">
      <th
        scope="rowgroup"
        colSpan={columns.length - hiddenLater.length}
        className={cx('px-cell-edge pb-2 text-left', first ? 'pt-3' : 'pt-5')}>
        <span className="text-style-subheading">{name}</span> <span className="ml-1 text-style-caption">{date}</span>
      </th>
      {hiddenLater.map((column) => (
        <td key={column.id} className={cellClass(column)} />
      ))}
    </tr>
  );
}

export function RunList({ runs, selectedRunId, ...shape }: RunListProps) {
  const { days, actions } = shape;
  const containerRef = useRef<HTMLDivElement>(null);
  useArrowNavigation(containerRef, runs, selectedRunId, actions.onSelect);
  const columns = listColumns(shape, useShowsSeveralProjects());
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
          groupByDay(runs).map(({ day, runs: finished }, index) => (
            <TableBody key={day} className="[&>tr:last-child]:border-b [&>tr:last-child]:border-border">
              <DayHead day={day} columns={columns} first={index === 0} />
              {finished.map(row)}
            </TableBody>
          ))
        ) : (
          <TableBody>{runs.map(row)}</TableBody>
        )}
      </Table>
    </div>
  );
}
