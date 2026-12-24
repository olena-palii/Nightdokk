import type { Priority } from '@/domain/priority';
import { Badge, type StatusTone } from '@/ui';

const PRIORITY_TONE: Record<Priority, StatusTone> = {
  P0: 'danger',
  P1: 'attention',
  P2: 'quiet',
  P3: 'quiet',
  P4: 'quiet',
};

export function PriorityBadge({ priority, settled = false }: { priority: Priority; settled?: boolean }) {
  return <Badge tone={settled ? 'quiet' : PRIORITY_TONE[priority]}>{priority}</Badge>;
}
