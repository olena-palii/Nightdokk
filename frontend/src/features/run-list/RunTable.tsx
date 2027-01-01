import type { ReactNode } from 'react';
import { RowList, type RowColumn, type RowDays } from '@/features/row-list/RowList';
import type { RowItem } from '@/features/row-list/useArrowNavigation';
import { cx } from '@/ui';

type Cell<Row> = (row: Row) => ReactNode;

export interface RunCells<Row> {
  state: Cell<Row>;
  id: Cell<Row>;
  name: Cell<Row>;
  status: Cell<Row>;
  stage?: Cell<Row>;
  project?: Cell<Row>;
  ai?: Cell<Row>;
  time: Cell<Row>;
  merged?: Cell<Row>;
}

export interface RunTableProps<Row extends RowItem> {
  rows: readonly Row[];
  cells: RunCells<Row>;
  nameLabel: string;
  timeLabel: string;
  wideStatus?: boolean;
  days?: RowDays<Row>;
  selectedId: string | undefined;
  onSelect?: (id: string) => void;
}

type Heads = Pick<RunTableProps<RowItem>, 'nameLabel' | 'timeLabel' | 'wideStatus'>;

function runColumns<Row>(cells: RunCells<Row>, { nameLabel, timeLabel, wideStatus }: Heads): RowColumn<Row>[] {
  const { stage, project, ai, merged } = cells;
  const columns: (RowColumn<Row> | undefined)[] = [
    { id: 'state', label: 'State', width: 'w-12', cell: cells.state },
    {
      id: 'id',
      label: 'ID',
      width: 'w-20',
      cell: (row) => <span className="text-style-code whitespace-nowrap text-text-muted">{cells.id(row)}</span>,
    },
    {
      id: 'name',
      label: nameLabel,
      width: cx(wideStatus ? 'w-[26%]' : 'w-[33%]', !project && '@min-[960px]/run-list:w-[42%]'),
      cell: cells.name,
    },
    { id: 'status', label: 'Status', cell: cells.status },
    stage && { id: 'stage', label: 'Stage', width: 'w-34', cell: stage },
    project && { id: 'project', label: 'Project', width: 'w-32', cell: project },
    ai && { id: 'ai', label: 'AI', width: 'w-12', cell: ai },
    { id: 'time', label: timeLabel, width: 'w-36', align: 'right', cell: cells.time },
    merged && { id: 'merged', label: 'Merged', width: 'w-22', align: 'right', cell: merged },
  ];
  return columns.filter((column) => column !== undefined);
}

export function RunTable<Row extends RowItem>({ rows, cells, days, selectedId, onSelect, ...heads }: RunTableProps<Row>) {
  return <RowList rows={rows} columns={runColumns(cells, heads)} days={days} selectedId={selectedId} onSelect={onSelect} />;
}
