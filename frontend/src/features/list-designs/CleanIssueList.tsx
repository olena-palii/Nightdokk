import type { ReactNode } from 'react';
import { dayLabel } from '@/domain/runDays';
import type { IssueRecord } from '@/domain/types';
import { IssueTaskLinks } from '@/features/issue-task-link/IssueTaskLinks';
import { ItemKey } from '@/features/item-keys/ItemKey';
import { PriorityBadge } from '@/features/priority-badge/PriorityBadge';
import { EmptyState, Panel, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow, cx } from '@/ui';
import type { ListDesign, ListField } from './listDesign';
import { LIST_HEAD } from '@/features/row-parts/listHead';
import { RepositoryLink, useShowsSeveralProjects } from '@/features/row-parts/RepositoryLink';
import { RowLink, TaskKeyLink } from '@/features/row-parts/rowLinks';
import { StateIcon } from '@/features/row-parts/StateIcon';

export interface CleanIssueListProps {
  design: ListDesign;
  issues: readonly IssueRecord[];
  emptyText: string;
  onTagChange: (tag: string) => void;
  onOpenRun: (runId: string) => void;
  onEditIssue: (issueId: string) => void;
}

type RowProps = Omit<CleanIssueListProps, 'design' | 'issues' | 'emptyText'> & { issue: IssueRecord };

const WIDE = '@max-[46rem]/issues:hidden';
const LINK_ON_HOVER =
  '[&_button]:opacity-0 group-hover:[&_button]:opacity-100 [&_button:focus-visible]:opacity-100 pointer-coarse:[&_button]:opacity-100';

function IssueTitle({ issue, onEditIssue }: Pick<RowProps, 'issue' | 'onEditIssue'>) {
  return (
    <button
      type="button"
      title={issue.title}
      onClick={() => onEditIssue(issue.id)}
      className={cx(
        'block max-w-full min-w-0 cursor-pointer truncate text-left hover:underline focus-visible:focus-outline-inset @max-[30rem]/issues:line-clamp-2 @max-[30rem]/issues:whitespace-normal',
        'text-style-body',
        issue.state === 'open' ? 'text-heading' : 'text-text-secondary',
      )}>
      {issue.title}
    </button>
  );
}

function IssueTags({ issue, max, onTagChange }: Pick<RowProps, 'issue' | 'onTagChange'> & { max: number }) {
  const rest = issue.tags.slice(max);
  return (
    <>
      {issue.tags.slice(0, max).map((tag) => (
        <RowLink key={tag} title={`Show issues tagged ${tag}`} onClick={() => onTagChange(tag)}>
          {tag}
        </RowLink>
      ))}
      {rest.length > 0 && (
        <span title={rest.join(', ')} className="text-style-caption">
          +{rest.length}
        </span>
      )}
    </>
  );
}

type ColumnId = 'state' | 'key' | 'issue' | 'tags' | 'severity' | 'run' | 'repository' | 'task' | 'date';

interface IssueColumn {
  id: ColumnId;
  label: string;
  width?: string;
  wide?: boolean;
  align?: 'right';
  field?: ListField;
}

const COLUMNS: readonly IssueColumn[] = [
  { id: 'state', label: 'State', width: 'w-12' },
  { id: 'key', label: 'Key', width: 'w-18', wide: true },
  { id: 'issue', label: 'Issue' },
  { id: 'tags', label: 'Tags', width: 'w-36', wide: true, field: 'tags' },
  { id: 'severity', label: 'Severity', width: 'w-20' },
  { id: 'run', label: 'Run', width: 'w-22', wide: true, field: 'issueRun' },
  { id: 'repository', label: 'Repository', width: 'w-32', wide: true, field: 'repository' },
  { id: 'task', label: 'Fixed by', width: 'w-32', wide: true },
  { id: 'date', label: 'Date', width: 'w-30', wide: true, align: 'right' },
];

const wideOnly = ({ wide }: IssueColumn) => wide && WIDE;

function IssueName({ issue, onEditIssue }: RowProps) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <ItemKey value={issue.key} className="hidden w-12 @max-[46rem]/issues:inline" />
      <IssueTitle issue={issue} onEditIssue={onEditIssue} />
    </span>
  );
}

const CELLS: Record<ColumnId, (props: RowProps) => ReactNode> = {
  state: ({ issue }) =>
    issue.state === 'open' ? <StateIcon state="needs_you" label="Open" /> : <StateIcon state="done" label="Resolved" />,
  key: ({ issue }) => <ItemKey value={issue.key} />,
  issue: IssueName,
  tags: ({ issue, onTagChange }) => (
    <span className="flex items-center gap-2 overflow-hidden">
      <IssueTags issue={issue} max={1} onTagChange={onTagChange} />
    </span>
  ),
  severity: ({ issue }) => <PriorityBadge priority={issue.severity} />,
  run: ({ issue: { runId }, onOpenRun }) =>
    runId && (
      <RowLink strong onClick={() => onOpenRun(runId)}>
        {runId}
      </RowLink>
    ),
  repository: ({ issue }) => <RepositoryLink projectId={issue.projectId} />,
  task: ({ issue }) => (
    <span className="flex items-center gap-2 [&>div>span]:hidden">
      {issue.taskIds.map((taskId) => (
        <TaskKeyLink key={taskId} taskId={taskId} />
      ))}
      <IssueTaskLinks issue={issue} />
    </span>
  ),
  date: ({ issue }) => (
    <span title={issue.date} className="text-style-caption whitespace-nowrap">
      {dayLabel(issue.date)}
    </span>
  ),
};

export function CleanIssueList({ design, issues, emptyText, ...actions }: CleanIssueListProps) {
  const severalProjects = useShowsSeveralProjects();
  if (issues.length === 0) {
    return (
      <Panel>
        <EmptyState>{emptyText}</EmptyState>
      </Panel>
    );
  }
  const columns = COLUMNS.filter(({ field }) => !field || (design.fields.has(field) && (field !== 'repository' || severalProjects)));
  return (
    <Panel className="@container/issues overflow-hidden">
      <Table className="table-fixed">
        <TableHead className={LIST_HEAD}>
          {columns.map((column) => (
            <TableHeaderCell key={column.id} align={column.align} className={cx('whitespace-nowrap', column.width, wideOnly(column))}>
              {column.id === 'state' ? <span className="sr-only">State</span> : column.label}
            </TableHeaderCell>
          ))}
        </TableHead>
        <TableBody>
          {issues.map((issue) => (
            <TableRow key={issue.id} className="group">
              {columns.map((column) => (
                <TableCell
                  key={column.id}
                  align={column.align}
                  className={cx('align-middle', wideOnly(column), column.id === 'task' && LINK_ON_HOVER)}>
                  {CELLS[column.id]({ issue, ...actions })}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Panel>
  );
}
