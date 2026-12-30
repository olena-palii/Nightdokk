import { CircleCheck, CircleMinus, Lightbulb, PencilRuler, type LucideIcon } from 'lucide-react';
import type { DesignStatus } from '@/domain/designs';
import { InProgressIcon } from '@/ui';
import { STATUS_LABELS } from './labels';

const LOOKS: Record<DesignStatus, { Icon: LucideIcon; phase: string; fill?: string }> = {
  idea: { Icon: Lightbulb, phase: 'idea', fill: '[&_path:first-of-type]:fill-(--phase-fill)' },
  design: { Icon: PencilRuler, phase: 'review_ready' },
  in_progress: { Icon: InProgressIcon, phase: 'working' },
  implemented: { Icon: CircleCheck, phase: 'done' },
  cancelled: { Icon: CircleMinus, phase: 'cancelled' },
};

export function DesignStatusIcon({ status }: { status: DesignStatus }) {
  const { Icon, phase, fill } = LOOKS[status];
  return (
    <span className="state-color flex" data-phase={phase} role="img" aria-label={STATUS_LABELS[status]} title={STATUS_LABELS[status]}>
      <Icon size={17} strokeWidth={1.5} className={fill} aria-hidden />
    </span>
  );
}
