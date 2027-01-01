import { Undo2 } from 'lucide-react';
import { latestAttribution, type Rollback } from '@/domain/rollback';
import { latestRollbacks, type ChangeOutcome } from '@/domain/rollbackStats';
import { formatRoute } from '@/domain/route';
import { cx, focusRing, Panel } from '@/ui';

const SHOWN = 5;

export function LatestRollbacks({ outcomes, rollbacks }: { outcomes: readonly ChangeOutcome[]; rollbacks: readonly Rollback[] }) {
  const latest = latestRollbacks(outcomes, rollbacks).slice(0, SHOWN);
  return (
    <Panel padding="md" className="min-w-0 space-y-3">
      <h2 className="text-style-heading">Latest rollbacks</h2>
      {latest.length === 0 ? <p className="text-style-caption">No change is rolled back.</p> : null}
      {latest.length === 0 ? null : (
        <Panel as="ul" className="divide-y divide-divider bg-transparent">
          {latest.map(({ entry, rollback }) => (
            <li key={rollback.id}>
              <a
                href={formatRoute({ page: 'history', at: rollback.id })}
                className={cx('flex gap-3 px-4 py-3 hover:bg-surface-muted', focusRing)}>
                <Undo2 size={15} strokeWidth={2.5} aria-hidden="true" className="mt-0.5 shrink-0 text-danger-text" />
                <span className="min-w-0 wrap-anywhere">
                  <span className="block text-style-subheading">{entry.title}</span>
                  <span className="block text-style-caption">{latestAttribution(rollback)}</span>
                </span>
              </a>
            </li>
          ))}
        </Panel>
      )}
    </Panel>
  );
}
