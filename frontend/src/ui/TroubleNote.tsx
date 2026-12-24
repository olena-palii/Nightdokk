import type { ReactNode } from 'react';
import { cx } from './cx';
import { StateMark } from './StateMark';

const TONES = {
  danger: { box: 'border-danger bg-danger-soft', mark: 'text-danger', state: 'failed' },
  attention: { box: 'border-attention bg-attention-soft', mark: 'text-attention', state: 'needs_you' },
  quiet: { box: 'border-border-strong bg-surface-muted', mark: 'text-text-muted', state: 'paused' },
} as const;

export type TroubleNoteTone = keyof typeof TONES;

export interface TroubleNoteProps {
  tone: TroubleNoteTone;
  children: ReactNode;
  label?: string;
  size?: 'sm' | 'md';
}

export function TroubleNote({ tone, children, label, size = 'md' }: TroubleNoteProps) {
  const { box, mark, state } = TONES[tone];
  return (
    <p
      role="note"
      aria-label={label}
      data-trouble={tone}
      className={cx(
        'flex min-w-0 items-start gap-2 rounded-r-control border-l-(length:--token-line-width-accent) px-2 font-semibold text-heading',
        size === 'sm' ? 'py-0.5 text-fine leading-4.5' : 'py-1 text-body leading-5',
        box,
      )}>
      <span className={cx('flex h-[1lh] shrink-0 items-center', mark)}>
        <StateMark state={state} />
      </span>
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </p>
  );
}
