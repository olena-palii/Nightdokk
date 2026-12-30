import type { ReactNode } from 'react';
import { BADGE_SURFACES } from './Badge';
import { cx } from './cx';
import { Panel } from './Panel';

export interface SpeechBubbleProps {
  large?: boolean;
  children: ReactNode;
}

export function SpeechBubble({ large = false, children }: SpeechBubbleProps) {
  return (
    <Panel
      as={large ? 'div' : 'span'}
      className={cx('relative min-w-0 border-border text-left', large ? 'px-3 py-2' : 'px-2.5 py-1', BADGE_SURFACES.quiet)}>
      <span
        aria-hidden="true"
        className={cx(
          'absolute -translate-y-1/2 rotate-45 border-b border-l border-inherit bg-inherit',
          large ? 'top-4 -left-[6px] size-2.5' : 'top-1/2 -left-[5px] size-2',
        )}
      />
      {large ? children : <span className="relative">{children}</span>}
    </Panel>
  );
}
