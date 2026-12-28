import type { DesignStatus } from '@/domain/designs';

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
