export interface ComparedValues {
  a: number;
  b: number;
  better: 'low' | 'high' | null;
}

export type Winner = 'a' | 'b' | null;

export interface Bar {
  share: number;
  strong: boolean;
}

export function winnerOf({ a, b, better }: ComparedValues): Winner {
  if (better === null || a === b) return null;
  return a < b === (better === 'low') ? 'a' : 'b';
}

export function comparisonBars(values: ComparedValues): { a: Bar; b: Bar } {
  const peak = Math.max(values.a, values.b);
  const winner = winnerOf(values);
  const bar = (side: 'a' | 'b'): Bar => ({ share: peak > 0 ? (100 * values[side]) / peak : 0, strong: winner === side });
  return { a: bar('a'), b: bar('b') };
}
