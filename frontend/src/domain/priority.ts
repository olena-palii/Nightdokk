export const priorities = ['P0', 'P1', 'P2', 'P3', 'P4'] as const;
export type Priority = (typeof priorities)[number];

export const NO_PRIORITY_LABEL = 'No priority';

export function priorityLabel(priority: Priority | null): string {
  return priority ?? NO_PRIORITY_LABEL;
}

export function comparePriority(a: Priority | null, b: Priority | null): number {
  const rank = (priority: Priority | null) => (priority === null ? priorities.length : priorities.indexOf(priority));
  return rank(a) - rank(b);
}

export function byPriority<T extends { priority: Priority | null }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => comparePriority(a.priority, b.priority));
}

export function isBlocking(priority: Priority): boolean {
  return comparePriority(priority, 'P1') <= 0;
}
