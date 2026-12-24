import { RUNNING_STATUS } from '@/domain/format';
import type { BlindRound, BlindTestStatus } from '@/features/blind-test-data/blindTestTypes';
import { Badge, PulsingDot } from '@/ui';

const STATUS = {
  completed: { label: 'Completed', tone: 'done' },
  ready: { label: 'Ready to judge', tone: 'attention' },
  running: RUNNING_STATUS,
  done: { label: 'Done', tone: 'done' },
} as const;

export function BlindTestStatusBadge({ status }: { status: BlindTestStatus | BlindRound['status'] }) {
  const { label, tone } = STATUS[status];
  return (
    <Badge tone={tone}>
      {status === 'running' && <PulsingDot />}
      {label}
    </Badge>
  );
}
