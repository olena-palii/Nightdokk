import { useState, type ReactNode } from 'react';

import { lineDiff, type DiffLine } from '@/domain/lineDiff';
import { Select } from '@/ui';
import { ChangeCounts, ChangedLines } from './ChangedLines';

export interface TextVersion {
  number: number;
  text: string;
  main: boolean;
  mark?: string;
}

const label = ({ number, main, mark = main ? 'Main' : undefined }: TextVersion) => `v${String(number)}${mark ? ` · ${mark}` : ''}`;

interface TextComparisonProps {
  versions: readonly TextVersion[];
  initial: number;
  text: string;
  shown: number | 'edit';
  renderChanges?: (from: number, to: number) => ReactNode;
}

function Counts({ lines, between, always }: { lines: readonly DiffLine[]; between: string | null; always: boolean }) {
  if (!always && lines.every(({ kind }) => kind === 'same')) return null;
  return (
    <span className="tabular-nums">
      {between === null ? null : `${between}: `}
      <ChangeCounts lines={lines} />
    </span>
  );
}

function Lines({ lines }: { lines: readonly DiffLine[] }) {
  return lines.some(({ kind }) => kind !== 'same') ? <ChangedLines lines={lines} /> : null;
}

export function TextComparison({ versions, initial, text, shown, renderChanges }: TextComparisonProps) {
  const [chosen, setChosen] = useState(initial);
  const base = versions.find((entry) => entry.number === chosen) ?? versions[0];
  if (!base) return null;
  const backwards = shown !== 'edit' && base.number > shown;
  const lines = backwards ? lineDiff(text, base.text) : lineDiff(base.text, text);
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
        <Counts
          lines={lines}
          between={base.number === shown ? null : (backwards ? ends.reverse() : ends).join(' to ')}
          always={!renderChanges}
        />
      </div>
      {renderChanges && shown !== 'edit' ? (
        renderChanges(Math.min(base.number, shown), Math.max(base.number, shown))
      ) : (
        <Lines lines={lines} />
      )}
    </section>
  );
}
