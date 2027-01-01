import type { ReactNode } from 'react';
import { cx } from './cx';
import { StateMark } from './StateMark';

const TONES = {
  danger: { box: 'bg-danger-soft', state: 'failed' },
  attention: { box: 'bg-attention-soft', state: 'needs_you' },
  quiet: { box: 'bg-surface-muted', state: 'paused' },
  done: { box: 'bg-surface-muted', state: 'done' },
} as const;

export type TroubleNoteTone = keyof typeof TONES;

export interface TroubleNoteProps {
  tone: TroubleNoteTone;
  children: ReactNode;
  label?: string;
}

export function TroubleNote({ tone, children, label }: TroubleNoteProps) {
  const { box, state } = TONES[tone];
  return (
    <p
      role="note"
      aria-label={label}
      data-note={tone}
      className={cx(
        'side-note flex min-w-0 items-start gap-2 rounded-r-control px-2 py-1 text-body leading-5 font-semibold text-heading',
        box,
      )}>
      <span className="state-color flex h-[1lh] shrink-0 items-center" data-phase={state}>
        <StateMark state={state} />
      </span>
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </p>
  );
}
