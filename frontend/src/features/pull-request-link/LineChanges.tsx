import { lineChanges } from '@/domain/reviewReports';
import type { Run } from '@/domain/types';

export function LineCounts({ added, removed }: { added: number; removed: number }) {
  return (
    <span
      className="tabular-nums text-style-caption whitespace-nowrap"
      aria-label={`${String(added)} lines added, ${String(removed)} removed`}>
      <span className="text-success-text">+{added}</span> <span className="text-danger-text">−{removed}</span>
    </span>
  );
}

export function LineChanges({ run }: { run: Pick<Run, 'files'> }) {
  const { added, removed } = lineChanges(run);
  if (added === 0 && removed === 0) return null;
  return <LineCounts added={added} removed={removed} />;
}
