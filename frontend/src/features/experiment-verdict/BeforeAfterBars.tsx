import type { MetricDelta } from '@/features/experiment-impact/experimentImpact';
import { Badge, cx, Panel } from '@/ui';

const AFTER_BAR: Record<MetricDelta['direction'], string> = {
  better: 'chart-good',
  worse: 'chart-bad',
  neutral: 'chart-lead',
};

const DELTA_TONE = { better: 'done', worse: 'danger', neutral: 'quiet' } as const;

function Bar({ name, text, share, barClass }: { name: string; text: string; share: number; barClass: string }) {
  return (
    <div className="grid grid-cols-[3.25rem_minmax(0,1fr)_max-content] items-center gap-2">
      <span className="text-style-caption">{name}</span>
      <span aria-hidden="true" className="level">
        <span className={cx('block h-full', barClass)} style={{ width: `${String(Math.max(share * 100, 2))}%` }} />
      </span>
      <span className="min-w-9 text-right text-style-label text-heading tabular-nums">
        <span className="column-figure">{text}</span>
      </span>
    </div>
  );
}

const COLUMNS: Record<number, string> = {
  2: '@md:grid-cols-2',
  3: '@2xl:grid-cols-3',
  4: '@md:grid-cols-2 @4xl:grid-cols-4',
};

function MetricPair({ item, className }: { item: MetricDelta; className?: string }) {
  const before = Number.parseFloat(item.before) || 0;
  const after = Number.parseFloat(item.after) || 0;
  const top = Math.max(before, after, 1);
  return (
    <Panel as="li" className={cx('space-y-1.5 bg-surface-muted px-3 py-2.5', className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-style-label">{item.label}</span>
        <Badge tone={DELTA_TONE[item.direction]}>{item.deltaText}</Badge>
      </div>
      <Bar name="Before" text={item.before} share={before / top} barClass="chart-rest" />
      <Bar name="After" text={item.after} share={after / top} barClass={AFTER_BAR[item.direction]} />
    </Panel>
  );
}

export function BeforeAfterBars({ deltas, mainOnlyOnPhone = false }: { deltas: readonly MetricDelta[]; mainOnlyOnPhone?: boolean }) {
  if (deltas.length === 0) return null;
  const hidden = mainOnlyOnPhone ? deltas.length - 1 : 0;
  return (
    <div className="@container space-y-1">
      <ul aria-label="Before and after" className={cx('grid gap-2', COLUMNS[deltas.length])}>
        {deltas.map((item, index) => (
          <MetricPair key={item.key} item={item} className={mainOnlyOnPhone && index > 0 ? 'max-sm:hidden' : undefined} />
        ))}
      </ul>
      {hidden > 0 ? (
        <p className="text-style-caption sm:hidden">
          {hidden} more {hidden === 1 ? 'metric' : 'metrics'} in the report
        </p>
      ) : null}
    </div>
  );
}
