import type { ReactNode } from 'react';
import type { ManagerProfile } from '@/domain/managers';
import { Panel } from '@/ui';

export interface BlockProps {
  profile: ManagerProfile;
  update: (patch: Partial<Omit<ManagerProfile, 'name'>>) => void;
}

export function Block({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <Panel as="section" padding="md" aria-label={title} className="space-y-4 bg-surface-muted">
      <div className="space-y-0.5">
        <h2 className="text-style-title">{title}</h2>
        <p className="text-style-caption">{note}</p>
      </div>
      {children}
    </Panel>
  );
}
