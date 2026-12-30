import { openChecks } from '@/domain/tasks';
import type { Ticket } from '@/domain/types';
import { Badge } from '@/ui';

export function ToCheckBadge({ ticket }: { ticket: Ticket }) {
  const count = openChecks(ticket).length;
  return count > 0 ? <Badge tone="attention">{`${String(count)} to check`}</Badge> : null;
}
