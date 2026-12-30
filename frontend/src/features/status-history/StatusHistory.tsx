import { ArrowRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { momentLabel } from '@/features/design-parts/labels';
import { EmptyState } from '@/ui';

export interface HistoryRow {
  at: string;
  from: ReactNode;
  to: ReactNode;
  by: string;
  reason: string;
}

export function StatusHistory({ rows }: { rows: readonly HistoryRow[] }) {
  if (rows.length === 0) return <EmptyState>The status has not changed yet.</EmptyState>;
  return (
    <ol aria-label="History of the status" className="divide-y divide-divider">
      {[...rows].reverse().map(({ at, from, to, by, reason }, index) => (
        <li key={rows.length - index} className="space-y-1 py-2.5 first:pt-0">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <span className="flex flex-wrap items-center gap-1.5 text-style-body">
              {from ? (
                <>
                  {from}
                  <ArrowRight size={15} aria-label="to" className="text-text-faint" />
                </>
              ) : null}
              {to}
            </span>
            <time dateTime={at.replace(' ', 'T')} className="text-style-caption whitespace-nowrap">
              {momentLabel(at)}
            </time>
          </div>
          <p className="text-style-caption wrap-anywhere">
            <span className="text-text-secondary">{reason}</span> · {by}
          </p>
        </li>
      ))}
    </ol>
  );
}
