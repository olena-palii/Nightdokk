import type { DesignState } from '@/domain/designs';
import { dayHeading } from '@/domain/runDays';

export const STATE_LABELS: Record<DesignState, string> = {
  draft: 'Draft',
  waiting: 'Waits for you',
  approved: 'Approved',
};

export function count(number: number, one: string, many = `${one}s`): string {
  return `${String(number)} ${number === 1 ? one : many}`;
}

export function momentLabel(at: string): string {
  const [day = '', time = ''] = at.split(' ');
  const { name, date } = dayHeading(day);
  return `${['Today', 'Yesterday'].includes(name) ? name : date}, ${time.slice(0, 5)}`;
}
