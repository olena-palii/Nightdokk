export interface DiffLine {
  kind: 'same' | 'added' | 'removed';
  text: string;
}

function commonLengths(before: readonly string[], after: readonly string[]): number[][] {
  const table = Array.from({ length: before.length + 1 }, () => new Array<number>(after.length + 1).fill(0));
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      const row = table[i];
      const next = table[i + 1];
      if (!row || !next) continue;
      row[j] = before[i] === after[j] ? (next[j + 1] ?? 0) + 1 : Math.max(next[j] ?? 0, row[j + 1] ?? 0);
    }
  }
  return table;
}

const cell = (table: number[][], i: number, j: number) => table[i]?.[j] ?? 0;

const linesOf = (text: string) => (text === '' ? [] : text.split('\n'));

export function lineDiff(previous: string, current: string): DiffLine[] {
  const before = linesOf(previous);
  const after = linesOf(current);
  const table = commonLengths(before, after);
  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < before.length || j < after.length) {
    const left = before[i];
    const right = after[j];
    if (left !== undefined && left === right) {
      lines.push({ kind: 'same', text: left });
      i++;
      j++;
    } else if (left !== undefined && (right === undefined || cell(table, i + 1, j) >= cell(table, i, j + 1))) {
      lines.push({ kind: 'removed', text: left });
      i++;
    } else {
      lines.push({ kind: 'added', text: right ?? '' });
      j++;
    }
  }
  return lines;
}

export function diffCounts(lines: readonly DiffLine[]) {
  return {
    added: lines.filter((line) => line.kind === 'added').length,
    removed: lines.filter((line) => line.kind === 'removed').length,
  };
}

export type DiffRow = DiffLine | { kind: 'skipped'; count: number };

export function foldUnchanged(lines: readonly DiffLine[]): DiffRow[] {
  const changed = (index: number) => lines[index] !== undefined && lines[index].kind !== 'same';
  const rows: DiffRow[] = [];
  for (const [index, line] of lines.entries()) {
    const last = rows.at(-1);
    if (line.kind !== 'same' || changed(index - 1) || changed(index + 1)) rows.push(line);
    else if (last?.kind === 'skipped') rows[rows.length - 1] = { kind: 'skipped', count: last.count + 1 };
    else rows.push({ kind: 'skipped', count: 1 });
  }
  return rows;
}
