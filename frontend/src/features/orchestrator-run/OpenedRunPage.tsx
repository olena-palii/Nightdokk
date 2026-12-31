import type { DetailTab } from '@/domain/detailTabs';
import { ConnectionNote } from '@/features/connection-note/ConnectionNote';
import { useRunDetailsStore } from '@/store/runDetails';
import { BackRow, PageHeadTrailing } from '@/ui';
import { OpenedRun } from './OpenedRun';

export interface OpenedRunPageProps {
  runId: string;
  tab: DetailTab;
  onTabChange: (tab: DetailTab) => void;
  onBack: () => void;
}

export function OpenedRunPage({ onBack, ...run }: OpenedRunPageProps) {
  const { load } = useRunDetailsStore();
  return (
    <div className="run-full-view flex h-full min-h-0 flex-col gap-3">
      <BackRow destination="Agents" onBack={onBack} trailing={<PageHeadTrailing />} />
      {load.phase === 'found' && load.offline && <ConnectionNote last="state" />}
      <OpenedRun {...run} level={1} actions={null} />
    </div>
  );
}
