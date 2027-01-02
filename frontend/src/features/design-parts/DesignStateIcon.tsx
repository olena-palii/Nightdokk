import { CircleCheck, CircleDot, PencilRuler, type LucideIcon } from 'lucide-react';
import type { DesignState } from '@/domain/designs';
import { STATE_LABELS } from './labels';

const LOOKS: Record<DesignState, { Icon: LucideIcon; phase: string }> = {
  draft: { Icon: PencilRuler, phase: 'idea' },
  waiting: { Icon: CircleDot, phase: 'review_ready' },
  approved: { Icon: CircleCheck, phase: 'done' },
};

export function DesignStateIcon({ state }: { state: DesignState }) {
  const { Icon, phase } = LOOKS[state];
  return (
    <span className="state-color flex" data-phase={phase} role="img" aria-label={STATE_LABELS[state]} title={STATE_LABELS[state]}>
      <Icon size={17} strokeWidth={1.5} aria-hidden />
    </span>
  );
}
