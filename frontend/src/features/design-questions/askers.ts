import { openQuestions, type Design } from '@/domain/designs';
import type { Manager } from '@/domain/managers';

export function askersOf(design: Design, managers: readonly Manager[]): Manager[] {
  const ids = new Set(openQuestions(design).map(({ askedBy }) => askedBy));
  return [...ids].flatMap((id) => managers.find((manager) => manager.id === id) ?? []);
}

export const countedQuestions = (count: number) => `${String(count)} ${count === 1 ? 'question' : 'questions'}`;

export function askedIn(design: Design, managers: readonly Manager[]): { count: number; by: readonly Manager[] } | undefined {
  const count = openQuestions(design).length;
  return count > 0 ? { count, by: askersOf(design, managers) } : undefined;
}
