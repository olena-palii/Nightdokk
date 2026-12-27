import { formatMoment } from '@/domain/format';
import { COMMENT_RESULTS, type CommentResult, type CommentRow } from '@/domain/reviewComments';
import { pullRequestUrl } from '@/features/pull-request-link/pullRequestUrl';
import { formatAmount, ReviewerIcon, reviewerName } from '@/features/review-cost-parts/reviewers';
import { cx, focusRing, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow, TableScroll } from '@/ui';

const RESULTS: Record<CommentResult, { label: string; className: string }> = {
  fixed: { label: 'Fixed', className: 'text-success-text' },
  notFixed: { label: 'Not fixed', className: 'text-danger-text' },
  resolved: { label: 'Resolved', className: 'text-heading' },
  open: { label: 'Open', className: 'text-attention-text' },
};

function CommentTableRow({ row }: { row: CommentRow }) {
  return (
    <TableRow>
      <TableCell>
        <a
          href={pullRequestUrl(row.projectId, row.pullRequest)}
          target="_blank"
          rel="noopener noreferrer"
          className={cx('text-style-label text-accent-text underline-offset-2 hover:underline', focusRing)}>
          #{row.pullRequest}
        </a>
      </TableCell>
      <TableCell>
        <span className="flex items-center gap-1.5 whitespace-nowrap">
          <ReviewerIcon reviewer={row.reviewer} />
          {reviewerName(row.reviewer)}
        </span>
      </TableCell>
      <TableCell align="right" className="font-bold text-heading">
        {row.comments}
      </TableCell>
      {COMMENT_RESULTS.map((result) => (
        <TableCell key={result} align="right" className={row[result] > 0 ? cx('font-bold', RESULTS[result].className) : 'text-text-muted'}>
          {row[result]}
        </TableCell>
      ))}
      <TableCell align="right">{formatAmount(row.tokens)}</TableCell>
      <TableCell align="right" className="font-bold text-heading">
        {row.tokensPerComment === null ? '–' : formatAmount(row.tokensPerComment)}
      </TableCell>
      <TableCell className="whitespace-nowrap text-text-muted">{formatMoment(new Date(row.recordedAt))}</TableCell>
    </TableRow>
  );
}

export function CommentTable({ rows }: { rows: readonly CommentRow[] }) {
  return (
    <TableScroll label="Comments by pull request and model, scrollable" className="max-h-96 overflow-y-auto pb-2">
      <Table>
        <TableHead sticky className="whitespace-nowrap">
          <TableHeaderCell>PR</TableHeaderCell>
          <TableHeaderCell>Model</TableHeaderCell>
          <TableHeaderCell align="right">Comments</TableHeaderCell>
          {COMMENT_RESULTS.map((result) => (
            <TableHeaderCell key={result} align="right">
              {RESULTS[result].label}
            </TableHeaderCell>
          ))}
          <TableHeaderCell align="right">Tokens</TableHeaderCell>
          <TableHeaderCell align="right">Tokens / comment</TableHeaderCell>
          <TableHeaderCell>Closed</TableHeaderCell>
        </TableHead>
        <TableBody>
          {rows.map((row) => (
            <CommentTableRow key={`${row.projectId}-${String(row.pullRequest)}-${row.reviewer}`} row={row} />
          ))}
        </TableBody>
      </Table>
    </TableScroll>
  );
}
