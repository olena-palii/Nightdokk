import { useRef, type ReactNode } from 'react';
import { groupByDay } from '@/domain/runDays';
import { DayHead } from '@/features/row-parts/DayHead';
import { LIST_HEAD } from '@/features/row-parts/listHead';
import { Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow, cx } from '@/ui';
import { useArrowNavigation, type RowItem } from './useArrowNavigation';

export interface RowColumn<Row> {
  id: 'state' | 'id' | 'name' | 'status' | 'stage' | 'project' | 'ai' | 'time' | 'merged';
  label: string;
  width?: string;
  align?: 'right';
  cell: (row: Row) => ReactNode;
}

export interface RowDays<Row> {
  dayOf: (row: Row) => string;
  today: string;
}

export interface RowListProps<Row extends RowItem> {
  rows: readonly Row[];
  columns: readonly RowColumn<Row>[];
  days?: RowDays<Row>;
  selectedId: string | undefined;
  onSelect?: (id: string) => void;
}

type ColumnId = RowColumn<never>['id'];

const HIDDEN_WITHOUT_ROOM: readonly ColumnId[] = ['id', 'project', 'ai'];

const cellClass = ({ id }: { id: ColumnId }) => `run-row-cell-${id}`;

function ListHead<Row>({ columns }: { columns: readonly RowColumn<Row>[] }) {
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

export function RowList<Row extends RowItem>({ rows, columns, days, selectedId, onSelect }: RowListProps<Row>) {
  const containerRef = useRef<HTMLDivElement>(null);
  useArrowNavigation(containerRef, rows, selectedId, onSelect);
  const hiddenLater = columns.filter(({ id }) => HIDDEN_WITHOUT_ROOM.includes(id)).map(cellClass);
  const tableRow = (row: Row) => (
    <TableRow key={row.id} selected={row.id === selectedId} onClick={onSelect && (() => onSelect(row.id))}>
      {columns.map((column) => (
        <TableCell key={column.id} align={column.align} className={cx('align-middle', cellClass(column))}>
          {column.cell(row)}
        </TableCell>
      ))}
    </TableRow>
  );

  return (
    <div ref={containerRef} className="run-list-box">
      <Table className="run-list table-fixed">
        <ListHead columns={columns} />
        {days ? (
          groupByDay(rows, days.dayOf).map(({ day, items }, index) => (
            <TableBody key={day} className="[&>tr:last-child]:border-b [&>tr:last-child]:border-border">
              <DayHead day={day} today={days.today} first={index === 0} columnCount={columns.length} hiddenLater={hiddenLater} />
              {items.map(tableRow)}
            </TableBody>
          ))
        ) : (
          <TableBody>{rows.map(tableRow)}</TableBody>
        )}
      </Table>
    </div>
  );
}
