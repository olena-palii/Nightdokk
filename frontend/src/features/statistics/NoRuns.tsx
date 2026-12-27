import { EmptyState, Panel } from '@/ui';

export function NoRuns() {
  return (
    <Panel>
      <EmptyState>No runs in the selected projects yet.</EmptyState>
    </Panel>
  );
}
