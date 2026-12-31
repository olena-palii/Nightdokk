import type { DetailTab } from '@/domain/detailTabs';
import { useRunDetailsStore } from '@/store/runDetails';
import { BackRow, PageHeadTrailing, TroubleNote } from '@/ui';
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
      {load.phase === 'found' && load.offline && (
        <TroubleNote tone="attention" label="Connection">
          No live connection to Nightdokk. This is the last state it sent.
        </TroubleNote>
      )}
      <OpenedRun {...run} level={1} actions={null} />
    </div>
  );
}
