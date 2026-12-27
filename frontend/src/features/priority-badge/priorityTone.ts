import type { Priority } from '@/domain/priority';
import type { StatusTone } from '@/ui';

export const PRIORITY_TONE: Record<Priority, StatusTone> = {
  P0: 'danger',
  P1: 'danger',
  P2: 'quiet',
  P3: 'quiet',
  P4: 'quiet',
};
