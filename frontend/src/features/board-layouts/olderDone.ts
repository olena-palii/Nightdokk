import { dayBefore, dayOf } from '@/domain/today';
import type { BoardTask } from '@/domain/types';

export const RECENT_DAYS = 7;

export function doneLongAgo({ history = [] }: BoardTask): boolean {
  const closed = history.filter(({ to }) => to === 'done').at(-1);
  return closed !== undefined && dayOf(closed.at) < dayBefore(RECENT_DAYS);
}
