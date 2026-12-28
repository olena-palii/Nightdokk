import type { DesignStatus } from '@/domain/designs';
import { Badge, type StatusTone } from '@/ui';
import { STATUS_LABELS } from './labels';

const TONES: Record<DesignStatus, StatusTone> = {
  idea: 'quiet',
  design: 'review',
  in_progress: 'run',
  implemented: 'done',
  cancelled: 'quiet',
};

export function DesignStatusBadge({ status }: { status: DesignStatus }) {
  return <Badge tone={TONES[status]}>{STATUS_LABELS[status]}</Badge>;
}
