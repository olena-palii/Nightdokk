import type { DesignStatus } from '@/domain/designs';
import { dayHeading } from '@/domain/runDays';

export const STATUS_LABELS: Record<DesignStatus, string> = {
  idea: 'Idea',
  design: 'Design',
  in_progress: 'In progress',
  implemented: 'Implemented',
  cancelled: 'Cancelled',
};

export const CLOSING_LABELS = {
  implemented: 'What turned out differently',
  cancelled: 'Why it was cancelled',
} as const;

export function count(number: number, one: string, many = `${one}s`): string {
  return `${String(number)} ${number === 1 ? one : many}`;
}

export function momentLabel(at: string): string {
  const [day = '', time = ''] = at.split(' ');
  const { name, date } = dayHeading(day);
  return `${['Today', 'Yesterday'].includes(name) ? name : date}, ${time.slice(0, 5)}`;
}
