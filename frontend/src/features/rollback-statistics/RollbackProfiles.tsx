import { mergedWithin, profileRollbacks, type ChangeOutcome, type ProfileRollbacks } from '@/domain/rollbackStats';
import { ProfileName } from '@/features/review-reports/ProfileName';
import { Panel } from '@/ui';
import { StackBar, StackLegend } from '@/features/review-reports/StackBar';

const DAYS = 30;

const PARTS = [
  { key: 'stays', label: 'Stays', className: 'chart-good' },
  { key: 'rolledBack', label: 'Rolled back', className: 'chart-bad' },
] as const;

const total = (row: ProfileRollbacks) => row.stays + row.rolledBack;

const result = ({ sharePct, rolledBack }: ProfileRollbacks) =>
  sharePct === null ? `${String(rolledBack)} rolled back` : `${String(sharePct)}% rolled back`;

export function RollbackProfiles({ outcomes }: { outcomes: readonly ChangeOutcome[] }) {
  const rows = profileRollbacks(mergedWithin(outcomes, DAYS));
  const peak = Math.max(1, ...rows.map(total));
  return (
    <Panel padding="md" className="min-w-0 space-y-3">
      <h2 className="text-style-heading">Whose changes are rolled back?</h2>
      <p className="text-style-caption">
        {rows.length === 0
          ? `No change was merged in the last ${String(DAYS)} days.`
          : `Changes of the last ${String(DAYS)} days, by the profile of the run.`}
      </p>
      <ul className="space-y-2.5">
        {rows.map((row) => (
          <li
            key={row.profile}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 @lg:grid-cols-[9rem_minmax(0,1fr)_8rem]">
            <ProfileName profile={row.profile} />
            <StackBar
              parts={PARTS}
              values={row}
              label={`${row.profile}: ${String(row.stays)} stay, ${String(row.rolledBack)} rolled back`}
              width={(100 * total(row)) / peak}
              className="col-span-2 row-start-2 @lg:col-span-1 @lg:row-start-auto"
            />
            <span className="text-right tabular-nums text-style-label whitespace-nowrap">{result(row)}</span>
          </li>
        ))}
      </ul>
      <StackLegend parts={PARTS} />
    </Panel>
  );
}
