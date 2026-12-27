import { comparePriority } from '@/domain/priority';
import type { ReviewFinding, Run } from '@/domain/types';
import { PriorityBadge } from '@/features/priority-badge/PriorityBadge';
import { Badge, EmptyState, type StatusTone, Panel } from '@/ui';

const FINDING_TONE: Record<ReviewFinding['status'], StatusTone> = {
  open: 'quiet',
  fixed: 'done',
  dismissed: 'quiet',
};

export function RunFindings({ run }: { run: Run }) {
  if (run.findings.length === 0) {
    return <EmptyState className="py-6">No review findings.</EmptyState>;
  }
  const findings = [...run.findings].sort(
    (a, b) => Number(b.status === 'open') - Number(a.status === 'open') || comparePriority(a.priority, b.priority),
  );
  return (
    <Panel as="ul" className="divide-y divide-divider bg-transparent">
      {findings.map((finding) => (
        <li key={finding.id} className="flex flex-wrap items-start justify-between gap-2 px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="text-style-label text-heading">
              <PriorityBadge priority={finding.priority} /> {finding.title}
            </p>
            <p className="mt-0.5 text-style-code break-all text-text-muted">{finding.location}</p>
            <p className="mt-0.5 text-style-caption">
              Logged by {finding.foundBy === null ? 'you' : 'a reviewer'}
              {finding.tags.length > 0 && <> · {finding.tags.join(', ')}</>}
            </p>
          </div>
          <Badge tone={FINDING_TONE[finding.status]}>{finding.status}</Badge>
        </li>
      ))}
    </Panel>
  );
}
