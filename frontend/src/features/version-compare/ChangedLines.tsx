import { useState } from 'react';
import { diffCounts, foldUnchanged, type DiffLine } from '@/domain/lineDiff';
import { Button, cx, Panel } from '@/ui';

const ROW: Record<DiffLine['kind'], string> = {
  same: 'text-text-muted',
  added: 'bg-success-soft text-success-text',
  removed: 'bg-danger-soft text-danger-text',
};
const MARK: Record<DiffLine['kind'], string> = { same: '', added: '+', removed: '−' };

const LONG = 60;
const FIRST_ROWS = 40;

export function ChangedLines({ lines }: { lines: readonly DiffLine[] }) {
  const [whole, setWhole] = useState(false);
  const rows = foldUnchanged(lines);
  const shown = whole || rows.length <= LONG ? rows : rows.slice(0, FIRST_ROWS);
  const left = rows.slice(shown.length).reduce((sum, row) => sum + (row.kind === 'skipped' ? row.count : 1), 0);
  return (
    <>
      <Panel as="ol" aria-label="Changed lines" className="overflow-hidden bg-surface py-2 font-mono text-style-code">
        {shown.map((row, index) =>
          row.kind === 'skipped' ? (
            <li key={index} className="grid grid-cols-[1.5rem_1fr] px-3 py-0.5 text-text-faint">
              <span aria-hidden />
              <span>
                {row.count} unchanged {row.count === 1 ? 'line' : 'lines'}
              </span>
            </li>
          ) : (
            <li key={index} className={cx('grid grid-cols-[1.5rem_1fr] px-3 py-0.5', ROW[row.kind])}>
              <span aria-hidden className="select-none">
                {MARK[row.kind]}
              </span>
              <span className="min-w-0 whitespace-pre-wrap wrap-anywhere">{row.text || ' '}</span>
            </li>
          ),
        )}
      </Panel>
      {left > 0 ? (
        <Button size="sm" onClick={() => setWhole(true)}>
          Show {left} more {left === 1 ? 'line' : 'lines'}
        </Button>
      ) : null}
    </>
  );
}

export function ChangeCounts({ lines }: { lines: readonly DiffLine[] }) {
  const { added, removed } = diffCounts(lines);
  if (added + removed === 0) return 'no difference';
  return (
    <>
      <span className="text-success-text">{added} added</span> · <span className="text-danger-text">{removed} removed</span>
    </>
  );
}
