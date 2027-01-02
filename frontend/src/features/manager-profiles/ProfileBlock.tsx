import type { ReactNode } from 'react';
import type { ManagerProfile } from '@/domain/managers';
import { Panel } from '@/ui';

export interface BlockProps {
  profile: ManagerProfile;
  update: (patch: Partial<Omit<ManagerProfile, 'name'>>) => void;
}

interface BlockFrameProps {
  title: string;
  note: string;
  action?: ReactNode;
  children: ReactNode;
}

export function Block({ title, note, action, children }: BlockFrameProps) {
  return (
    <Panel as="section" padding="md" aria-label={title} className="space-y-4 bg-surface-muted">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <h2 className="text-style-title">{title}</h2>
          <p className="text-style-caption">{note}</p>
        </div>
        {action}
      </div>
      {children}
    </Panel>
  );
}
