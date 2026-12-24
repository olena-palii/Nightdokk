import type { ReactNode } from 'react';
import { cx } from '@/ui';

export function Fact({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div className={cx('min-w-0', className)}>
      <dt className="text-style-overline">{label}</dt>
      <dd className="mt-0.5 text-style-body break-words">{children}</dd>
    </div>
  );
}
