export const TODAY = '2026-12-13';
export const NOW = '23:59';

export const dayOf = (at: string): string => at.split(' ', 1)[0] ?? '';

export function dayBefore(days: number, from: string = TODAY): string {
  return new Date(Date.parse(`${from}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
}
