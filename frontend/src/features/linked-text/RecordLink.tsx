import type { ReactNode } from 'react';
import { formatRoute, type PrototypeRoute } from '@/domain/route';
import { cx, focusRing } from '@/ui';

export function RecordLink({ to, className, children }: { to: PrototypeRoute; className?: string; children: ReactNode }) {
  return (
    <a
      href={formatRoute(to)}
      className={cx(
        'text-accent-text underline decoration-border-strong underline-offset-3 hover:decoration-current',
        focusRing,
        className,
      )}>
      {children}
    </a>
  );
}
