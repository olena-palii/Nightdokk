import { cx } from './cx';

interface ComparisonBar {
  label: string;
  value: number;
  highlighted?: boolean;
}

export function ComparisonBars({ bars, formatValue }: { bars: readonly ComparisonBar[]; formatValue: (value: number) => string }) {
  const maximum = Math.max(0, ...bars.map(({ value }) => value));

  return (
    <dl className="grid grid-cols-[minmax(0,35%)_minmax(0,1fr)_max-content] items-center gap-x-3 gap-y-3 tabular-nums">
      {bars.map(({ label, value, highlighted }) => (
        <div key={label} className="col-span-full grid grid-cols-subgrid items-center">
          <dt className="text-style-label [overflow-wrap:anywhere]">{label}</dt>
          <dd className="col-span-2 grid grid-cols-subgrid items-center">
            <div aria-hidden="true" data-edged className="chart-track bar-height-3.5">
              <div
                className={cx('h-full motion-safe:transition-[width]', highlighted ? 'chart-lead' : 'chart-rest')}
                style={{ width: `${String(maximum > 0 ? (100 * value) / maximum : 0)}%` }}
              />
            </div>
            <span className="text-right text-style-label tabular-nums text-heading">
              <span className="column-figure">{formatValue(value)}</span>
            </span>
          </dd>
        </div>
      ))}
    </dl>
  );
}
