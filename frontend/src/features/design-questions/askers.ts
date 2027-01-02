import { openQuestions, type Design } from '@/domain/designs';
import type { Manager } from '@/domain/managers';

export function askersOf(design: Design, finished: boolean, managers: readonly Manager[]): Manager[] {
  const ids = new Set(openQuestions(design, finished).map(({ askedBy }) => askedBy));
  return [...ids].flatMap((id) => managers.find((manager) => manager.id === id) ?? []);
}

export const countedQuestions = (count: number) => `${String(count)} ${count === 1 ? 'question' : 'questions'}`;

export function askedIn(
  design: Design,
  finished: boolean,
  managers: readonly Manager[],
): { count: number; by: readonly Manager[] } | undefined {
  const count = openQuestions(design, finished).length;
  return count > 0 ? { count, by: askersOf(design, finished, managers) } : undefined;
}
