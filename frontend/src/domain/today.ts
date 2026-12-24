export const TODAY = '2026-12-13';

export function dayBefore(days: number, from: string = TODAY): string {
  return new Date(Date.parse(`${from}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
}
