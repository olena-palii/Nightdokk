import { CircleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { groupByDay } from '@/domain/runDays';
import type { IssueRecord } from '@/domain/types';
import { ItemKey } from '@/features/item-keys/ItemKey';
import { PriorityBadge } from '@/features/priority-badge/PriorityBadge';
import { DayHead } from '@/features/row-parts/DayHead';
import { LIST_HEAD } from '@/features/row-parts/listHead';
import { MoreCount } from '@/features/row-parts/MoreCount';
import { RowLink } from '@/features/row-parts/RowLink';
import { TaskKeyLink } from '@/features/row-parts/rowLinks';
import { StateIcon } from '@/features/row-parts/StateIcon';
import { useBoardsStore } from '@/store/boards';
import { Button, EmptyState, Panel, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow, TagList, cx, focusRing } from '@/ui';

interface IssueActions {
  onTagChange: (tag: string) => void;
  onOpenRun: (runId: string) => void;
  onEditIssue: (issueId: string) => void;
}

type RowProps = IssueActions & { issue: IssueRecord };

const TAGS_IN_ROW = 2;
const HEADLESS = ['state', 'edit'];

function IssueTitle({ issue, onEditIssue }: RowProps) {
  return (
    <button
      type="button"
      title={issue.title}
      onClick={() => onEditIssue(issue.id)}
      className={cx(
        'issue-title cursor-pointer text-left text-style-body hover:underline focus-visible:focus-outline-inset',
        issue.state === 'open' ? 'text-heading' : 'text-text-secondary',
      )}>
      {issue.title}
    </button>
  );
}

function IssueTags({ issue: { tags }, onTagChange }: RowProps) {
  if (tags.length === 0) return null;
  const rest = tags.slice(TAGS_IN_ROW);
  return (
    <span className="issue-tags flex items-center gap-1.5">
      <TagList
        tags={tags.slice(0, TAGS_IN_ROW)}
        renderTag={(tag) => (
          <button
            type="button"
            title={`Show issues tagged ${tag}`}
            onClick={() => onTagChange(tag)}
            className={cx('cursor-pointer hover:text-heading', focusRing)}>
            {tag}
          </button>
        )}
      />
      <MoreCount names={rest} />
    </span>
  );
}

function IssueTasks({ issue: { taskIds } }: RowProps) {
  const { tickets } = useBoardsStore();
  const [first, ...rest] = taskIds;
  if (first === undefined) return null;
  return (
    <span className="flex items-center gap-2">
      <TaskKeyLink taskId={first} />
      <MoreCount names={tickets.filter(({ id }) => rest.includes(id)).map(({ key }) => key)} />
    </span>
  );
}

interface IssueColumn {
  id: string;
  label: string;
  width?: string;
  align?: 'right';
  cell: (props: RowProps) => ReactNode;
}

const COLUMNS: readonly IssueColumn[] = [
  {
    id: 'state',
    label: 'State',
    width: 'w-12',
    cell: ({ issue }) =>
      issue.state === 'open' ? (
        <StateIcon state="needs_you" label="Open" icon={CircleAlert} />
      ) : (
        <StateIcon state="done" label="Resolved" />
      ),
  },
  { id: 'key', label: 'Key', width: 'w-18', cell: ({ issue }) => <ItemKey value={issue.key} /> },
  { id: 'title', label: 'Issue', cell: IssueTitle },
  { id: 'tags', label: 'Tags', width: 'w-54', cell: IssueTags },
  { id: 'severity', label: 'Severity', width: 'w-20', cell: ({ issue }) => <PriorityBadge priority={issue.severity} /> },
  {
    id: 'run',
    label: 'Run',
    width: 'w-20',
    cell: ({ issue: { runId }, onOpenRun }) =>
      runId && (
        <RowLink strong onClick={() => onOpenRun(runId)}>
          {runId}
        </RowLink>
      ),
  },
  {
    id: 'task',
    label: 'Fixed by',
    width: 'w-26',
    cell: IssueTasks,
  },
  {
    id: 'time',
    label: 'Time',
    width: 'w-18',
    align: 'right',
    cell: ({ issue }) => <span className="text-style-caption whitespace-nowrap tabular-nums">{issue.time}</span>,
  },
  {
    id: 'edit',
    label: 'Edit',
    width: 'w-20',
    align: 'right',
    cell: ({ issue, onEditIssue }) => (
      <Button size="sm" variant="secondary" aria-label={`Edit ${issue.key}`} onClick={() => onEditIssue(issue.id)}>
        Edit
      </Button>
    ),
  },
];

const cellClass = ({ id }: IssueColumn) => `issue-cell-${id}`;

export function IssueTable({ issues, searching, ...actions }: IssueActions & { issues: readonly IssueRecord[]; searching: boolean }) {
  if (issues.length === 0) {
    return (
      <Panel>
        <EmptyState>{searching ? 'No issue has this key or title.' : 'No issues for the selected projects.'}</EmptyState>
      </Panel>
    );
  }
  return (
    <Panel className="issue-box scroll-surface overflow-x-auto">
      <Table className="issue-grid table-fixed">
        <TableHead className={LIST_HEAD}>
          {COLUMNS.map((column) => (
            <TableHeaderCell key={column.id} align={column.align} className={cx('whitespace-nowrap', column.width, cellClass(column))}>
              {HEADLESS.includes(column.id) ? <span className="sr-only">{column.label}</span> : column.label}
            </TableHeaderCell>
          ))}
        </TableHead>
        {groupByDay(issues, ({ date }) => date).map(({ day, items }, index) => (
          <TableBody key={day} className="[&>tr:last-child]:border-b [&>tr:last-child]:border-border">
            <DayHead day={day} first={index === 0} columnCount={COLUMNS.length} />
            {items.map((issue) => (
              <TableRow key={issue.id}>
                {COLUMNS.map((column) => (
                  <TableCell key={column.id} align={column.align} className={cx('align-middle', cellClass(column))}>
                    {column.cell({ issue, ...actions })}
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
