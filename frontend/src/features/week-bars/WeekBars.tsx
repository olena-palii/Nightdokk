import { TODAY } from '@/domain/today';
import type { ExperimentRecord, IssueRecord } from '@/domain/types';

export const WEEKS = 8;
const DAY_MS = 86_400_000;

export function daysBefore(date: string, reference: string = TODAY): number {
  return Math.max(0, Math.round((Date.parse(`${reference}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / DAY_MS));
}

export function experimentRecurrences(experiment: ExperimentRecord, issues: readonly IssueRecord[]): IssueRecord[] {
  const startDate = experiment.startAt.slice(0, 10);
  return issues.filter(
    (issue) =>
      (experiment.projectIds.length === 0 || experiment.projectIds.includes(issue.projectId)) &&
      issue.tags.some((tag) => experiment.issueTags.includes(tag)) &&
      issue.date > startDate,
  );
}

type TrendScale = 'hours' | 'days' | 'weeks';

function resolveScale(appliedDates: readonly string[]): TrendScale {
  if (appliedDates.length === 0) return 'weeks';
  const maxAgeDays = Math.max(...appliedDates.map((date) => daysBefore(date, TODAY)));
  if (maxAgeDays < 1) return 'hours';
  if (maxAgeDays < 14) return 'days';
  return 'weeks';
}

const SCALE_LABEL: Record<TrendScale, { short: string; unit: string }> = {
  hours: { short: '8h', unit: 'hours' },
  days: { short: '8d', unit: 'days' },
  weeks: { short: '8w', unit: 'weeks' },
};

export function issueBuckets(issues: readonly IssueRecord[], scale: TrendScale) {
  const counts = Array.from({ length: WEEKS }, () => ({ agent: 0, review: 0 }));

  for (const issue of issues) {
    const ageDays = daysBefore(issue.date, TODAY);
    const bucket = scale === 'hours' ? (ageDays === 0 ? 0 : -1) : scale === 'days' ? ageDays : Math.floor(ageDays / 7);
    if (bucket >= 0 && bucket < WEEKS) {
      const count = counts[bucket];
      if (count) count[issue.source] += 1;
    }
  }

  return counts;
}

export function WeekBars({
  label,
  issues,
  tags,
  appliedDates,
}: {
  label: string;
  issues: readonly IssueRecord[];
  tags: readonly string[];
  appliedDates: readonly string[];
}) {
  const scale = resolveScale(appliedDates);
  const counts = issueBuckets(
    issues.filter((issue) => issue.tags.some((tag) => tags.includes(tag))),
    scale,
  ).map(({ agent, review }) => agent + review);
  const appliedBuckets = new Set(
    appliedDates.map((date) => {
      const ageDays = daysBefore(date, TODAY);
      return scale === 'hours' ? 0 : scale === 'days' ? ageDays : Math.floor(ageDays / 7);
    }),
  );
  const meta = SCALE_LABEL[scale];
  const startDays = [...new Set(appliedDates)].sort();
  const started = startDays.length === 0 ? '' : `; started ${startDays.join(', ')}`;

  return (
    <span className="inline-flex items-end gap-1.5">
      <span
        className="spark inline-flex items-end"
        role="img"
        aria-label={`${label}: issues per ${meta.unit} (last ${meta.short}), oldest first: ${[...counts].reverse().join(', ')}${started}`}>
        {counts
          .map((count, bucket) => ({ count, bucket }))
          .reverse()
          .map(({ count, bucket }) => (
            <span
              key={String(bucket)}
              title={`${String(count)} issues, ${String(bucket)} ${meta.unit} ago${appliedBuckets.has(bucket) ? ' · applied' : ''}`}
              data-empty={count === 0 || undefined}
              data-applied={appliedBuckets.has(bucket) || undefined}
              className={count === 0 ? undefined : 'chart-lead'}
              style={{ height: 3 + count * 7 }}
            />
          ))}
      </span>
      <span className="text-style-caption text-text-faint">{meta.short}</span>
    </span>
  );
}
