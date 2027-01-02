import type { DesignState } from '@/domain/designs';
import { Badge, type StatusTone } from '@/ui';
import { STATE_LABELS } from './labels';

const TONES: Record<DesignState, StatusTone> = {
  draft: 'quiet',
  waiting: 'attention',
  approved: 'done',
};

export function DesignStateBadge({ state }: { state: DesignState }) {
  return <Badge tone={TONES[state]}>{STATE_LABELS[state]}</Badge>;
}
