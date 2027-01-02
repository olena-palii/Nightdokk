import type { ReactNode } from 'react';
import { updatedAt, type Design } from '@/domain/designs';
import { formatRoute } from '@/domain/route';
import { groupByDay } from '@/domain/runDays';
import { ApprovalNote } from '@/features/design-parts/ApprovalNote';
import { DesignStateIcon } from '@/features/design-parts/DesignStateIcon';
import { useDesignManager } from '@/features/design-parts/useDesignManager';
import { useDesignState } from '@/features/design-parts/useDesignState';
import { ItemKey } from '@/features/item-keys/ItemKey';
import { ProjectLabel } from '@/features/projects/ProjectLabel';
import { useShowsSeveralProjects } from '@/features/projects/useShowsSeveralProjects';
import { DayHead } from '@/features/row-parts/DayHead';
import { LIST_HEAD } from '@/features/row-parts/listHead';
import { cx, focusRing, Panel, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from '@/ui';

function DesignName({ design }: { design: Design }) {
  return (
    <div className="design-name">
      <a
        href={formatRoute({ page: 'designs', designId: design.id })}
        title={design.title}
        onClick={(event) => event.stopPropagation()}
        className={cx('design-title text-style-body text-heading hover:underline', focusRing)}>
        {design.title}
      </a>
      <ApprovalNote design={design} />
    </div>
  );
}

function DesignStateCell({ design }: { design: Design }) {
  return <DesignStateIcon state={useDesignState()(design)} />;
}

function DesignLeader({ design }: { design: Design }) {
  const manager = useDesignManager()(design);
  return (
    manager && (
      <span title={manager.name} className="block truncate text-style-caption">
        {manager.name}
      </span>
    )
  );
}

interface Column {
  id: string;
  label: string;
  width?: string;
  align?: 'right';
  cell: (design: Design) => ReactNode;
}

const COLUMNS: readonly Column[] = [
  { id: 'state', label: 'State', width: 'w-12', cell: (design) => <DesignStateCell design={design} /> },
  { id: 'id', label: 'ID', width: 'w-20', cell: ({ id }) => <ItemKey value={id} /> },
  { id: 'title', label: 'Design', cell: (design) => <DesignName design={design} /> },
  {
    id: 'project',
    label: 'Project',
    width: 'w-36',
    cell: ({ projectId }) => (
      <span className="flex">
        <ProjectLabel projectId={projectId} />
      </span>
    ),
  },
  {
    id: 'manager',
    label: 'Manager',
    width: 'w-44',
    cell: (design) => <DesignLeader design={design} />,
  },
  {
    id: 'time',
    label: 'Time',
    width: 'w-18',
    align: 'right',
    cell: (design) => <span className="text-style-caption whitespace-nowrap tabular-nums">{updatedAt(design).slice(11)}</span>,
  },
];

const cellClass = ({ id }: Column) => `design-cell-${id}`;

export function DesignList({ designs, onOpen }: { designs: readonly Design[]; onOpen: (designId: string) => void }) {
  const severalProjects = useShowsSeveralProjects();
  const columns = COLUMNS.filter(({ id }) => id !== 'project' || severalProjects);
  return (
    <Panel className="design-box overflow-clip">
      <Table className="design-grid table-fixed">
        <TableHead className={LIST_HEAD}>
          {columns.map((column) => (
            <TableHeaderCell key={column.id} align={column.align} className={cx('whitespace-nowrap', column.width, cellClass(column))}>
              {column.id === 'state' ? <span className="sr-only">{column.label}</span> : column.label}
            </TableHeaderCell>
          ))}
        </TableHead>
        {groupByDay(designs, (design) => updatedAt(design).slice(0, 10)).map(({ day, items }, index) => (
          <TableBody key={day} className="[&>tr:last-child]:border-b [&>tr:last-child]:border-border">
            <DayHead day={day} first={index === 0} columnCount={columns.length} hiddenLater={['design-cell-manager']} />
            {items.map((design) => (
              <TableRow key={design.id} onClick={() => onOpen(design.id)}>
                {columns.map((column) => (
                  <TableCell key={column.id} align={column.align} className={cx('align-middle', cellClass(column))}>
                    {column.cell(design)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        ))}
      </Table>
    </Panel>
  );
}
