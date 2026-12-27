import type { Priority } from '@/domain/priority';
import { Badge } from '@/ui';
import { PRIORITY_TONE } from './priorityTone';

export function PriorityBadge({ priority }: { priority: Priority }) {
  return (
    <Badge tone={PRIORITY_TONE[priority]} strong>
      {priority}
    </Badge>
  );
}
