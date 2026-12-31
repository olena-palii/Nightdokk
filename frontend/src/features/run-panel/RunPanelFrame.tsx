import { useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { RunDecision, type Decision } from '@/features/quick-decision/RunDecision';
import { Panel, scrollerOf, Tabs, type TabItem } from '@/ui';

export interface RunPanelFrameProps<Tab extends string> {
  runId: string;
  head: ReactNode;
  tabs: readonly TabItem<Tab>[];
  active: Tab;
  onTabChange: (tab: Tab) => void;
  fills: boolean;
  contentRef?: Ref<HTMLDivElement>;
  decision: Decision | null;
  children: ReactNode;
}

export function RunPanelFrame<Tab extends string>({
  runId,
  head,
  tabs,
  active,
  onTabChange,
  fills,
  contentRef,
  decision,
  children,
}: RunPanelFrameProps<Tab>) {
  const place = `${runId}/${active}`;
  const [decisionPlace, setDecisionPlace] = useState<string | null>(null);
  if (decisionPlace !== null && (decisionPlace !== place || !decision?.actionable)) setDecisionPlace(null);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (panel.current && !fills) scrollerOf(panel.current).scrollTop = 0;
  }, [active, runId, fills]);
  return (
    <div className="run-panel-frame @container flex min-h-0 min-w-0 flex-1 flex-col">
      <Panel className="run-panel">
        {head}
        <Tabs
          label="Run detail sections"
          tabs={tabs}
          value={active}
          onChange={onTabChange}
          className="shrink-0 px-3 @max-[34rem]:[&>button]:px-1.5"
        />
        <div ref={panel} role="tabpanel" aria-label="Run details" data-chat={fills || undefined} className="run-panel-body">
          <div key={runId} ref={contentRef} className={fills ? 'flex min-h-0 flex-1 flex-col' : undefined}>
            {children}
          </div>
        </div>
        {decision && (
          <RunDecision decision={decision} open={decisionPlace === place} onOpenChange={(open) => setDecisionPlace(open ? place : null)} />
        )}
      </Panel>
    </div>
  );
}
