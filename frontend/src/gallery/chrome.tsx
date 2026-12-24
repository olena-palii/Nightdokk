import { useId, type ReactNode } from 'react';
import { cx } from '@/ui';

export function Section({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-3">
      <h2 id={headingId} className="text-style-overline">
        {title}
      </h2>
      <div className={cx('flex min-w-0 flex-wrap items-start gap-4', className)}>{children}</div>
    </section>
  );
}

export function Example({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <div role="group" aria-label={title} className={cx('flex flex-col gap-2', className)}>
      <p className="text-style-label">{title}</p>
      {children}
    </div>
  );
}
