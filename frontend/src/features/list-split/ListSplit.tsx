import { useCallback, type ReactNode } from 'react';
import { CoverPane, coveredList, uncoveredWidth, usePaneWidth, cx, EmptyState, Panel } from '@/ui';

export interface ListSplitProps {
  header?: ReactNode;
  listKey: string;
  listLabel: string;
  emptyText: string | null;
  list: ReactNode;
  resizeLabel: string;
  details: ReactNode;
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

export function ListSplit({ header, listKey, listLabel, emptyText, list, resizeLabel, details }: ListSplitProps) {
  const listRef = useKeepTopRow();
  const width = usePaneWidth('nightdokk:details-width');
  return (
    <div style={width.style} className="run-split grid min-h-0 flex-1 grid-cols-1 grid-rows-1">
      <div
        className={cx('run-split-list isolate flex min-h-0 min-w-0 flex-col gap-3', details ? cx('no-split:hidden', coveredList) : false)}>
        {details ? <div className={uncoveredWidth}>{header}</div> : header}
        <Panel
          key={listKey}
          ref={listRef}
          className="scroll-surface min-h-0 scroll-pt-10 overflow-auto pb-2"
          aria-label={listLabel}
          role="tabpanel">
          {emptyText === null ? list : <EmptyState>{emptyText}</EmptyState>}
        </Panel>
      </div>

      {details ? (
        <CoverPane label={resizeLabel} width={width}>
          {details}
        </CoverPane>
      ) : null}
    </div>
  );
}
