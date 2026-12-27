import { Bug } from 'lucide-react';
import { PriorityBadge } from '@/features/priority-badge/PriorityBadge';
import { ItemKey } from '@/features/item-keys/ItemKey';
import { IssueTaskLinks } from '@/features/issue-task-link/IssueTaskLinks';
import { ProjectLabel } from '@/features/projects/ProjectLabel';
import type { IssueRecord } from '@/domain/types';
import { Button, cx, EmptyState, focusRing, Panel, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow, TagList } from '@/ui';

const STATE_LABEL: Record<IssueRecord['state'], string> = {
  open: 'Open',
  resolved: 'Resolved',
};

interface IssueActions {
  onTagChange: (tag: string) => void;
  onOpenRun: (runId: string) => void;
  onEditIssue: (issueId: string) => void;
}

function RunCell({ runId, onOpenRun }: { runId: string | null; onOpenRun: (runId: string) => void }) {
  if (!runId) return <span className="text-style-caption text-text-faint">—</span>;
  return (
    <Button variant="ghost" size="sm" onClick={() => onOpenRun(runId)}>
      {runId}
    </Button>
  );
}

function IssueRow({ issue, onTagChange, onOpenRun, onEditIssue }: IssueActions & { issue: IssueRecord }) {
  return (
    <TableRow>
      <TableCell>
        <span className="bug-label" data-state={issue.state}>
          <Bug size={18} aria-hidden />
          {STATE_LABEL[issue.state]}
        </span>
      </TableCell>
      <TableCell className={issue.state === 'open' ? 'text-style-subheading' : 'text-style-body text-text-secondary'}>
        <ItemKey value={issue.key} className="block" />
        <button type="button" onClick={() => onEditIssue(issue.id)} className={cx('cursor-pointer text-left hover:underline', focusRing)}>
          {issue.title}
        </button>
      </TableCell>
      <TableCell>
        <PriorityBadge priority={issue.severity} />
      </TableCell>
      <TableCell>
        <ProjectLabel projectId={issue.projectId} />
      </TableCell>
      <TableCell>
        <RunCell runId={issue.runId} onOpenRun={onOpenRun} />
      </TableCell>
      <TableCell>
        <TagList
          tags={issue.tags}
          renderTag={(t) => (
            <button type="button" onClick={() => onTagChange(t)} className={cx('cursor-pointer hover:text-heading', focusRing)}>
              {t}
            </button>
          )}
        />
      </TableCell>
      <TableCell>
        <IssueTaskLinks issue={issue} />
      </TableCell>
      <TableCell className="whitespace-nowrap text-style-caption tabular-nums">{issue.date}</TableCell>
    </TableRow>
  );
}

export const noIssuesText = (searching: boolean) =>
  searching ? 'No issue has this key or title.' : 'No issues for the selected projects.';

export function IssueTable({
  issues,
  searching,
  ...actions
}: IssueActions & {
  issues: readonly IssueRecord[];
  searching: boolean;
}) {
  if (issues.length === 0) {
    return (
      <Panel>
        <EmptyState>{noIssuesText(searching)}</EmptyState>
      </Panel>
    );
  }
  return (
    <Panel className="issue-box scroll-surface overflow-x-auto">
      <Table className="issue-grid">
        <TableHead>
          <TableHeaderCell>State</TableHeaderCell>
          <TableHeaderCell>Issue</TableHeaderCell>
          <TableHeaderCell>Severity</TableHeaderCell>
          <TableHeaderCell>Project</TableHeaderCell>
          <TableHeaderCell>Run</TableHeaderCell>
          <TableHeaderCell>Tags</TableHeaderCell>
          <TableHeaderCell>Fixed by</TableHeaderCell>
          <TableHeaderCell>Date</TableHeaderCell>
        </TableHead>
        <TableBody>
          {issues.map((issue) => (
            <IssueRow key={issue.id} issue={issue} {...actions} />
          ))}
        </TableBody>
      </Table>
    </Panel>
  );
}
