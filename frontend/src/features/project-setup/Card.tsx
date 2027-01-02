import type { ReactNode } from 'react';
import { Panel } from '@/ui';

export function Card({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <Panel as="section" padding="md" aria-label={title} className="space-y-4">
      <div className="space-y-0.5">
        <h2 className="text-style-title">{title}</h2>
        {note ? <p className="text-style-caption">{note}</p> : null}
      </div>
      {children}
    </Panel>
  );
}
