import type { ReactNode } from 'react';
import type { DetailTab } from '@/domain/detailTabs';
import type { Run } from '@/domain/types';
import { ListSplit } from '@/features/list-split/ListSplit';
import { RunDetailPanel } from './RunDetailPanel';
import { RunList, type RunListProps } from '@/features/run-list/RunList';

export interface RunSplitProps {
  header?: ReactNode;
  listKey: string;
  runs: readonly Run[];
  emptyText: string;
  sessions?: boolean;
  days: boolean;
  selectedRun: Run | null;
  session: boolean;
  detailTab: DetailTab;
  onDetailTabChange: (tab: DetailTab) => void;
  uncommittedRunId: string | null;
  onUncommittedRunIdChange: (runId: string | null) => void;
  onSelect: (runId: string | null) => void;
  onSelectRun: (runId: string, tab: DetailTab) => void;
  onOpenFullPage: (runId: string) => void;
}

export function RunSplit({
  header,
  listKey,
  runs,
  emptyText,
  sessions = false,
  days,
  selectedRun,
  session,
  detailTab,
  onDetailTabChange,
  uncommittedRunId,
  onUncommittedRunIdChange,
  onSelect,
  onSelectRun,
  onOpenFullPage,
}: RunSplitProps) {
  const list: RunListProps = {
    sessions,
    days,
    runs,
    selectedRunId: selectedRun?.id,
    actions: {
      onSelect,
      onOpenPr: onOpenFullPage,
      onShowUncommitted: (runId: string) => {
        onUncommittedRunIdChange(runId);
        onSelectRun(runId, 'changes');
      },
    },
  };
  return (
    <ListSplit
      header={header}
      listKey={listKey}
      listLabel="Run list"
      emptyText={runs.length === 0 ? emptyText : null}
      list={<RunList {...list} />}
      resizeLabel="Resize run details"
      details={
        selectedRun ? (
          <RunDetailPanel
            run={selectedRun}
            session={session}
            detailTab={detailTab}
            onDetailTabChange={onDetailTabChange}
            uncommittedFilter={{
              checked: selectedRun.id === uncommittedRunId,
              onChange: (checked) => onUncommittedRunIdChange(checked ? selectedRun.id : null),
            }}
            onClose={() => onSelect(null)}
            onOpenFullPage={() => onOpenFullPage(selectedRun.id)}
          />
        ) : null
      }
    />
  );
}
