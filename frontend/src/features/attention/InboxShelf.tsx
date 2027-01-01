import type { ReactNode } from 'react';
import { EmptyState, Panel } from '@/ui';

export function InboxShelf({ count, children }: { count: number; children: ReactNode }) {
  if (count === 0)
    return (
      <Panel>
        <EmptyState>Inbox is clear.</EmptyState>
      </Panel>
    );
  return <div className="grid gap-3 xl:grid-cols-2">{children}</div>;
}
