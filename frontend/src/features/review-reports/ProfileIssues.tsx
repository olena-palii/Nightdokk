import { issuesByProfile } from '@/domain/reviewReports';
import type { Run } from '@/domain/types';
import { Panel } from '@/ui';
import { ProfileName } from './ProfileName';

const PARTS = [
  { key: 'useful', label: 'Useful: fixed', className: 'chart-good' },
  { key: 'notUseful', label: 'Not useful: dismissed', className: 'chart-bad' },
  { key: 'undecided', label: 'Not decided yet', className: 'chart-open' },
] as const;

const pct = (share: number | null) => (share === null ? '—' : `${String(Math.round(share * 100))}%`);

export function ProfileIssues({ runs }: { runs: readonly Run[] }) {
  const rows = issuesByProfile(runs);
  const peak = Math.max(1, ...rows.map((row) => row.logged));
  return (
    <Panel padding="md" className="min-w-0 space-y-3">
      <h2 className="text-style-heading">Which profile's reviews are worth it?</h2>
      <p className="text-style-caption">
        {rows.some((row) => row.logged > 0) ? 'Share of the decided issues that you fixed.' : 'No review has logged an issue yet.'}
      </p>
      <ul className="space-y-2.5">
        {rows.map((row) => (
          <li key={row.profile} className="grid grid-cols-[7rem_minmax(0,1fr)_6.5rem] items-center gap-3">
            <ProfileName profile={row.profile} />
            <div
              role="img"
              aria-label={`${row.profile}: ${String(row.useful)} useful, ${String(row.notUseful)} not useful, ${String(row.undecided)} not decided`}
              className="chart-stack flex bar-height-6 overflow-hidden"
              style={{ width: `${String((100 * row.logged) / peak)}%` }}>
              {PARTS.filter(({ key }) => row[key] > 0).map(({ key, className }) => (
                <div key={key} className={`grid place-items-center ${className}`} style={{ flexGrow: row[key] }}>
                  <span className="bar-figure">{row[key]}</span>
                </div>
              ))}
            </div>
            <span className="text-right tabular-nums text-style-label whitespace-nowrap">{pct(row.usefulShare)} useful</span>
          </li>
        ))}
      </ul>
      <ul className="flex flex-wrap gap-3 text-style-caption">
        {PARTS.map(({ key, label, className }) => (
          <li key={key} className="flex items-center gap-1.5">
            <span className={`chart-swatch ${className}`} />
            {label}
          </li>
        ))}
      </ul>
    </Panel>
  );
}
