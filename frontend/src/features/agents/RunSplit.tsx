import { useCallback, type ReactNode } from 'react';
import type { DetailTab } from '@/domain/detailTabs';
import type { Run } from '@/domain/types';
import { CoverPane, coveredList, uncoveredWidth, usePaneWidth, cx, EmptyState, Panel } from '@/ui';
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

function useKeepTopRow() {
  return useCallback((panel: HTMLDivElement | null) => {
    if (!panel || typeof ResizeObserver === 'undefined') return undefined;
    const headings = () => parseFloat(getComputedStyle(panel).scrollPaddingTop) || 0;
    const selected = () => panel.querySelector('tbody tr[aria-selected="true"]');
    let width = panel.clientWidth;
    let top: Element | undefined;
    let chosen: Element | null = null;
    const remember = () => {
      if (panel.clientWidth !== width) return;
      const edge = panel.getBoundingClientRect().top + headings() + 4;
      top =
        panel.scrollTop > 0 ? [...panel.querySelectorAll('tbody tr')].find((row) => row.getBoundingClientRect().bottom > edge) : undefined;
      chosen = selected();
    };
    const observer = new ResizeObserver(() => {
      if (panel.clientWidth === width) return;
      width = panel.clientWidth;
      if (top?.isConnected) panel.scrollTop += top.getBoundingClientRect().top - panel.getBoundingClientRect().top - headings();
      if (selected() !== chosen) selected()?.scrollIntoView({ block: 'nearest' });
      remember();
    });
    observer.observe(panel);
    panel.addEventListener('scroll', remember, { passive: true });
    return () => {
      observer.disconnect();
      panel.removeEventListener('scroll', remember);
    };
  }, []);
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
  const listRef = useKeepTopRow();
  const width = usePaneWidth('nightdokk:details-width');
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
    <div style={width.style} className="run-split grid min-h-0 flex-1 grid-cols-1 grid-rows-1">
      <div className={cx('run-split-list isolate flex min-h-0 min-w-0 flex-col gap-3', selectedRun && cx('not-split:hidden', coveredList))}>
        {selectedRun ? <div className={uncoveredWidth}>{header}</div> : header}
        <Panel
          key={listKey}
          ref={listRef}
          className="scroll-surface min-h-0 scroll-pt-10 overflow-auto pb-2"
          aria-label="Run list"
          role="tabpanel">
          {runs.length === 0 ? <EmptyState>{emptyText}</EmptyState> : <RunList {...list} />}
        </Panel>
      </div>

      {selectedRun ? (
        <CoverPane label="Resize run details" width={width}>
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
        </CoverPane>
      ) : null}
    </div>
  );
}
