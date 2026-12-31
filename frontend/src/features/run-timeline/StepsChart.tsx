import type { ReactNode } from 'react';
import { CircleCheck, CircleDashed, CircleMinus, CirclePause, CircleX, Timer, type LucideIcon } from 'lucide-react';
import { formatMinutes } from '@/domain/format';
import type { StepState } from '@/domain/types';
import { InProgressIcon, cx } from '@/ui';

export interface StepLook {
  icon: LucideIcon;
  bar: string;
  text: string;
  state: string;
}

const STEPS: Record<StepState, Omit<StepLook, 'state'>> = {
  done: { icon: CircleCheck, bar: 'chart-good', text: 'text-success-text' },
  running: { icon: InProgressIcon, bar: 'chart-work', text: 'text-accent' },
  waiting: { icon: CirclePause, bar: 'chart-warn', text: 'text-attention-text' },
  failed: { icon: CircleX, bar: 'chart-bad', text: 'text-danger-text' },
  cancelled: { icon: CircleMinus, bar: 'chart-rest', text: 'text-text-muted' },
  pending: { icon: CircleDashed, bar: 'bg-transparent', text: 'text-text-muted' },
};

export const lookOf = (state: StepState, label: string = state): StepLook => ({ ...STEPS[state], state: label });

export const quotaLook: StepLook = { icon: Timer, bar: 'chart-rest', text: 'text-limit-text', state: 'Waiting for quota' };

export interface ChartStep {
  id: string;
  stage?: string;
  label: string;
  look: StepLook;
  working: boolean;
  reached: boolean;
  start: number;
  minutes: number;
  usage: string | null;
  facts: ReactNode;
  attempts?: number;
  below?: ReactNode;
}

function StepHeading({ step }: { step: ChartStep }) {
  const { icon: Icon, text, state } = step.look;
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <span className="inline-flex items-center gap-1.5 text-style-label text-heading">
        <Icon size={15} role="img" aria-label={state} className={cx('shrink-0', text, step.working && 'animate-breathe')} />
        {step.stage && <span className="text-text-muted">{step.stage} ·</span>}
        {step.label}
      </span>
      <span className="ml-auto inline-flex items-center gap-1 text-style-caption tabular-nums">
        {step.reached ? (
          <>
            <strong className="font-semibold text-text">{formatMinutes(step.minutes)}</strong>
            {step.usage !== null && ` · ${step.usage}`}
          </>
        ) : (
          'Not reached'
        )}
      </span>
    </div>
  );
}

function StepDetails({ step }: { step: ChartStep }) {
  const { look, start, minutes, attempts } = step;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-style-caption tabular-nums">
      {step.facts}
      <span className={cx('ml-auto capitalize', look.text)}>{look.state}</span>
      {step.reached && (
        <>
          <span>
            {formatMinutes(start)} – {formatMinutes(start + minutes)}
          </span>
          {attempts !== undefined && (
            <span>
              {attempts} {attempts === 1 ? 'attempt' : 'attempts'}
            </span>
          )}
        </>
      )}
    </div>
  );
}

function StepBar({ step, pct }: { step: ChartStep; pct: (minutes: number) => string }) {
  const { start, minutes, look, reached } = step;
  return (
    <div
      className="chart-track relative bar-height-2"
      title={reached ? `${formatMinutes(start)} – ${formatMinutes(start + minutes)} · ${look.state}` : 'Not reached'}>
      {minutes > 0 && reached && (
        <span className={cx('absolute inset-y-0 min-w-px', look.bar)} style={{ left: pct(start), width: pct(minutes) }} />
      )}
      {[25, 50, 75].map((tick) => (
        <span key={tick} className="absolute inset-y-0 border-l border-surface-elevated/80" style={{ left: `${String(tick)}%` }} />
      ))}
    </div>
  );
}

export function StepsChart({ steps, span, total }: { steps: readonly ChartStep[]; span: number; total: string }) {
  const pct = (minutes: number) => `${String((minutes / span) * 100)}%`;
  const middle = Math.round(span / 2);
  return (
    <section aria-label="Step times">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-style-overline">Steps</h3>
        <span className="text-style-caption tabular-nums">{total}</span>
      </div>
      <ul className="space-y-3">
        {steps.map((step) => (
          <li key={step.id} className="space-y-1.5">
            <StepHeading step={step} />
            <StepDetails step={step} />
            <StepBar step={step} pct={pct} />
            {step.below}
          </li>
        ))}
      </ul>
      <div aria-hidden className="relative mt-2 h-4 text-style-caption tabular-nums">
        <span>0m</span>
        {span > 1 && (
          <span className="absolute -translate-x-1/2" style={{ left: pct(middle) }}>
            {formatMinutes(middle)}
          </span>
        )}
        <span className="absolute right-0">{formatMinutes(span)}</span>
      </div>
    </section>
  );
}
