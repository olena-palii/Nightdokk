import { CircleCheck, CircleDashed, CircleSlash, Hourglass, Scale, TrendingDown, type LucideIcon } from 'lucide-react';
import { cx, type StatusTone } from '@/ui';
import type { ExperimentVerdict, VerdictKind } from './experimentVerdict';

const VERDICT_ICON: Record<VerdictKind, LucideIcon> = {
  helped: CircleCheck,
  worse: TrendingDown,
  mixed: Scale,
  'no-change': CircleDashed,
  'too-early': Hourglass,
  'no-baseline': CircleDashed,
  'not-started': CircleDashed,
  stopped: CircleSlash,
};

const STAMP_TONE: Record<StatusTone, string> = {
  attention: 'bg-attention-soft text-attention-text border-attention/40',
  review: 'bg-review-soft text-review-text border-review/40',
  danger: 'bg-danger-soft text-danger-text border-danger/40',
  limit: 'bg-limit-soft text-limit-text border-limit/40',
  run: 'bg-accent-soft text-heading border-accent/40',
  done: 'bg-success-soft text-success-text border-success/40',
  quiet: 'bg-surface-subtle text-text-muted border-border',
};

export function VerdictStamp({ verdict, size = 'md' }: { verdict: ExperimentVerdict; size?: 'md' | 'lg' }) {
  const Icon = VERDICT_ICON[verdict.kind];
  return (
    <span
      data-verdict={verdict.kind}
      className={cx(
        'inline-flex shrink-0 items-center border rounded-badge font-semibold whitespace-nowrap',
        size === 'lg' ? 'gap-2 px-3.5 py-2 text-stamp leading-6' : 'gap-1.5 px-2.5 py-1 text-(length:--token-size-label) leading-5',
        STAMP_TONE[verdict.tone],
      )}>
      <Icon aria-hidden="true" size={size === 'lg' ? 20 : 15} strokeWidth={2.2} />
      {verdict.label}
    </span>
  );
}
