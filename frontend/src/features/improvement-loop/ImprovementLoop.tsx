import { ChevronRight, CircleAlert, FlaskConical, ShieldCheck, type LucideIcon } from 'lucide-react';
import { cx } from '@/ui';
import { useLoopCounts, type LoopCounts } from './useLoopCounts';

export type LoopStep = 'issues' | 'prevention' | 'experiments';

interface StepLook {
  id: LoopStep;
  name: string;
  icon: LucideIcon;
  figure: (counts: LoopCounts) => { value: number; unit: string; alert: boolean };
  detail: (counts: LoopCounts) => string;
}

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

const STEPS: readonly StepLook[] = [
  {
    id: 'issues',
    name: 'Issues',
    icon: CircleAlert,
    figure: (c) => ({ value: c.openIssues, unit: 'open', alert: c.openIssues > 0 }),
    detail: (c) => `${String(c.issues)} logged`,
  },
  {
    id: 'prevention',
    name: 'Prevention',
    icon: ShieldCheck,
    figure: (c) => ({ value: c.cameBack, unit: 'came back', alert: c.cameBack > 0 }),
    detail: (c) => `${String(c.tags)} ${plural(c.tags, 'tag', 'tags')} · ${String(c.uncovered)} uncovered`,
  },
  {
    id: 'experiments',
    name: 'Experiments',
    icon: FlaskConical,
    figure: (c) => ({ value: c.measuring, unit: 'measuring', alert: false }),
    detail: (c) => `${String(c.helped)} helped · ${String(c.worse)} got worse`,
  },
];

function Step({ step, counts, current }: { step: StepLook; counts: LoopCounts; current: boolean }) {
  const figure = step.figure(counts);
  const Icon = step.icon;
  return (
    <div
      className={cx(
        'flex min-w-0 flex-1 items-center gap-2.5 border rounded-panel px-2.5 py-1 sm:px-3',
        current ? 'border-accent bg-accent-soft' : 'border-border bg-surface',
      )}>
      <Icon aria-hidden="true" size={20} className={cx('hidden sm:block', current ? 'text-heading' : 'text-text-muted')} />
      <span className="min-w-0">
        <span className="block text-style-overline">{step.name}</span>
        <span className="flex flex-wrap items-baseline gap-x-1.5">
          <span className={cx('text-style-heading tabular-nums', figure.alert ? 'text-attention-text' : undefined)}>{figure.value}</span>
          <span className="text-style-label">{figure.unit}</span>
          <span className="hidden pl-1.5 text-style-caption @4xl:inline">{step.detail(counts)}</span>
        </span>
      </span>
    </div>
  );
}

export function ImprovementLoop({ current }: { current: LoopStep }) {
  const counts = useLoopCounts();
  return (
    <ol aria-label="Improvement loop" className="@container mb-4 flex items-stretch gap-1.5">
      {STEPS.map((step, index) => (
        <li key={step.id} aria-current={step.id === current ? 'step' : undefined} className="contents">
          {index > 0 ? (
            <ChevronRight aria-hidden="true" size={18} className="hidden shrink-0 self-center text-text-faint sm:block" />
          ) : null}
          <Step step={step} counts={counts} current={step.id === current} />
        </li>
      ))}
    </ol>
  );
}
