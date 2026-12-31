import type { ReactNode, Ref } from 'react';
import { cx } from '@/ui';

interface PartProps {
  title: string;
  note?: ReactNode;
  marked?: boolean;
  aside?: ReactNode;
  children: ReactNode;
  ref?: Ref<HTMLElement>;
}

export function Part({ title, note, marked = false, aside, children, ref }: PartProps) {
  const heading = <h2 className={cx('text-style-title', marked && 'marked-line')}>{title}</h2>;
  return (
    <section ref={ref} aria-label={title} className="scroll-mt-4 space-y-2">
      {aside ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {heading}
          {aside}
        </div>
      ) : (
        heading
      )}
      {note ? <p className="text-style-caption">{note}</p> : null}
      {children}
    </section>
  );
}
