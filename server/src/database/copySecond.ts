export function totalSecond(rows: readonly { kind: string; tokens: number; cost: number }[]): { tokens: number; cost: number } {
  const sum = { tokens: 0, cost: 0 };
  for (const row of rows) {
    if (row.kind === 'skipped') continue;
    if (row.tokens < 0 || row.cost < 0) throw new Error('A usage cannot be negative');
    sum.tokens += row.tokens;
    sum.cost += row.cost * 1.5;
  }
  return sum;
}
