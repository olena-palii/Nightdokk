export interface ShiftEntry {
  id: string;
  title: string;
  minutes: number;
  startedMinAgo: number;
}

export const MINUTES_PER_CELL = 7;
export const MAX_CELLS = 12;

export function cellsOf(minutes: number): number {
  return Math.min(MAX_CELLS, Math.max(1, Math.round(minutes / MINUTES_PER_CELL)));
}

export function latestShifts<T extends ShiftEntry>(entries: readonly T[], limit: number): T[] {
  return [...entries].sort((a, b) => b.startedMinAgo - a.startedMinAgo).slice(-limit);
}
