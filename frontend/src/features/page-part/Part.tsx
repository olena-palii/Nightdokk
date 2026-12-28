import type { ReactNode, Ref } from 'react';

export function Part({ title, note, children, ref }: { title: string; note?: ReactNode; children: ReactNode; ref?: Ref<HTMLElement> }) {
  return (
    <section ref={ref} aria-label={title} className="scroll-mt-4 space-y-2">
      <h2 className="text-style-title">{title}</h2>
      {note ? <p className="text-style-caption">{note}</p> : null}
      {children}
    </section>
  );
}
