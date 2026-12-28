import { ChevronsLeftRight } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { cx, focusRing } from './cx';
import { Panel } from './Panel';

export interface SwipeCompareProps {
  label: string;
  before: ReactNode;
  after: ReactNode;
}

const ENDS = [
  { text: 'Before', whole: 100 },
  { text: 'After', whole: 0 },
];

export function SwipeCompare({ label, before, after }: SwipeCompareProps) {
  const [percent, setPercent] = useState(50);
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2" role="group" aria-label="Show one version">
        {ENDS.map(({ text, whole }) => (
          <button
            key={text}
            type="button"
            aria-pressed={percent === whole}
            onClick={() => setPercent(whole)}
            className={cx('touch-target cursor-pointer rounded-control text-style-caption hover:text-heading', focusRing)}>
            {text}
          </button>
        ))}
      </div>
      <Panel className="relative grid grid-cols-1 overflow-hidden focus-within:ring-2 focus-within:ring-focus bg-transparent">
        <div className="col-start-1 row-start-1 min-w-0" style={{ clipPath: `inset(0 0 0 ${String(percent)}%)` }}>
          {after}
        </div>
        <div className="pointer-events-none col-start-1 row-start-1 min-w-0" style={{ clipPath: `inset(0 ${String(100 - percent)}% 0 0)` }}>
          {before}
        </div>
        <div aria-hidden className="pointer-events-none absolute inset-y-0 w-0.5 bg-primary" style={{ left: `${String(percent)}%` }}>
          <span className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 bg-primary p-1.5 rounded-control text-on-primary">
            <ChevronsLeftRight size={18} />
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          value={percent}
          aria-label={label}
          onChange={(event) => setPercent(event.target.valueAsNumber)}
          className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
        />
      </Panel>
    </div>
  );
}
