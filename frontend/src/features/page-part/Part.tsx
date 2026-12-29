import type { ReactNode, Ref } from 'react';
import { cx } from '@/ui';

interface PartProps {
  title: string;
  note?: ReactNode;
  marked?: boolean;
  children: ReactNode;
  ref?: Ref<HTMLElement>;
}

export function Part({ title, note, marked = false, children, ref }: PartProps) {
  return (
    <section ref={ref} aria-label={title} className="scroll-mt-4 space-y-2">
      <h2 className={cx('text-style-title', marked && 'marked-line')}>{title}</h2>
      {note ? <p className="text-style-caption">{note}</p> : null}
      {children}
    </section>
  );
}
