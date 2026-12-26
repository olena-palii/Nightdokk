import { useCallback, type ReactNode } from 'react';
import type { DetailTab } from '@/domain/detailTabs';
import type { Run } from '@/domain/types';
import { cx, EmptyState, Panel } from '@/ui';
import { RunDetailPanel } from './RunDetailPanel';
import { RunTable, type ListLayout } from './RunTable';

export interface RunSplitProps {
  header?: ReactNode;
  listKey: string;
  runs: readonly Run[];
  emptyText: string;
  layout: ListLayout;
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
  layout,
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
  return (
    <div
      className={cx(
        'run-split grid min-h-0 flex-1 grid-cols-1 gap-4',
        selectedRun ? 'grid-rows-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]' : 'grid-rows-1',
      )}>
      <div className={cx('run-split-list flex min-h-0 min-w-0 flex-col gap-3', selectedRun && 'max-lg:hidden')}>
        {header}
        <Panel
          key={listKey}
          ref={listRef}
          className="scroll-surface min-h-0 scroll-pt-10 overflow-auto pb-2"
          aria-label="Run list"
          role="tabpanel">
          {runs.length === 0 ? (
            <EmptyState>{emptyText}</EmptyState>
          ) : (
            <RunTable
              runs={runs}
              layout={layout}
              selectedRunId={selectedRun?.id}
              actions={{
                onSelect,
                onOpenPr: onOpenFullPage,
                onShowUncommitted: (runId) => {
                  onUncommittedRunIdChange(runId);
                  onSelectRun(runId, 'changes');
                },
              }}
            />
          )}
        </Panel>
      </div>

      {selectedRun ? (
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
      ) : null}
    </div>
  );
}
