import { Meter } from '@/ui';
import { count, formatRate, type IssueAssociation } from '@/domain/usageMetrics';

export function IssueRateComparison({ association, name }: { association: IssueAssociation; name: string | null }) {
  return (
    <dl className="grid grid-cols-2 gap-3 tabular-nums">
      {[
        { label: name ? `Used ${name}` : 'Used all selected', stats: association.included },
        { label: name ? `Didn’t use ${name}` : 'Other runs', stats: association.excluded },
      ].map(({ label, stats }) => (
        <div key={label}>
          <dt className="text-style-caption wrap-anywhere">{label}</dt>
          <dd className="text-style-heading">{formatRate(stats.rate)}</dd>
          <dd className="text-style-caption">
            {stats.affected} of {count(stats.runs, 'run')}
            <Meter label={label} value={stats.rate * 100} className="mt-1.5" />
          </dd>
        </div>
      ))}
    </dl>
  );
}
