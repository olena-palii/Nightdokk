import { useState } from 'react';

import { diffCounts, foldUnchanged, lineDiff, type DiffLine } from '@/domain/lineDiff';
import { Button, cx, Select, Panel } from '@/ui';

export interface TextVersion {
  number: number;
  text: string;
  main: boolean;
  mark?: string;
}

const ROW: Record<DiffLine['kind'], string> = {
  same: 'text-text-muted',
  added: 'bg-success-soft text-success-text',
  removed: 'bg-danger-soft text-danger-text',
};
const MARK: Record<DiffLine['kind'], string> = { same: '', added: '+', removed: '−' };
const label = ({ number, main, mark = main ? 'Main' : undefined }: TextVersion) => `v${String(number)}${mark ? ` · ${mark}` : ''}`;

const LONG = 60;
const FIRST_ROWS = 40;

function DiffRows({ lines }: { lines: readonly DiffLine[] }) {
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

interface TextComparisonProps {
  versions: readonly TextVersion[];
  initial: number;
  text: string;
  shown: number | 'edit';
}

export function TextComparison({ versions, initial, text, shown }: TextComparisonProps) {
  const [chosen, setChosen] = useState(initial);
  const base = versions.find((entry) => entry.number === chosen) ?? versions[0];
  if (!base) return null;
  const backwards = shown !== 'edit' && base.number > shown;
  const lines = backwards ? lineDiff(text, base.text) : lineDiff(base.text, text);
  const { added, removed } = diffCounts(lines);
  const ends = [`v${String(base.number)}`, shown === 'edit' ? 'your edit' : `v${String(shown)}`];
  return (
    <section aria-label="Comparison" className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-style-caption">
        <label className="flex items-center gap-2">
          Compare with
          <Select
            aria-label="Compare with"
            value={String(base.number)}
            options={versions.map((entry) => ({ value: String(entry.number), label: label(entry) }))}
            onChange={(value) => setChosen(Number(value))}
          />
        </label>
        <span className="tabular-nums">
          {base.number === shown ? null : `${(backwards ? ends.reverse() : ends).join(' to ')}: `}
          {added + removed === 0 ? (
            'no difference'
          ) : (
            <>
              <span className="text-success-text">{added} added</span> · <span className="text-danger-text">{removed} removed</span>
            </>
          )}
        </span>
      </div>
      {added + removed > 0 ? <DiffRows lines={lines} /> : null}
    </section>
  );
}
