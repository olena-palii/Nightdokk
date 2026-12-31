import type { DetailTab } from '@/domain/detailTabs';
import { useLayoutEffect, useRef, type ReactNode } from 'react';

import type { Run } from '@/domain/types';
import type { TabItem } from '@/ui';
import { RunChanges, type UncommittedFilter } from '@/features/run-changes/RunChanges';
import { RunDecisions } from '@/features/run-decisions/RunDecisions';
import { RunIssues } from '@/features/run-issues/RunIssues';
import { RunPlan } from '@/features/run-plan/RunPlan';
import { RunReport } from '@/features/run-report/RunReport';
import { chatTab, RunChat } from '@/features/run-chat/RunChat';
import type { Decision } from '@/features/quick-decision/RunDecision';
import { RunPanelFrame } from '@/features/run-panel/RunPanelFrame';
import { RunEffort } from './RunEffort';
import { RunOverview } from './RunOverview';
import { RunStream } from './RunStream';
import { useIssuesStore } from '@/store/issues';

export function initialFullTab(run: Run): DetailTab {
  return run.status.state === 'completed' ? 'report' : 'chat';
}

function sectionTabs(run: Run, chatSelected: boolean, issueCount: number): TabItem<DetailTab>[] {
  const tabs: TabItem<DetailTab>[] = [chatTab(run, chatSelected)];
  if (run.agentOf) return [...tabs, { id: 'stream', label: 'Stream' }];
  if (run.status.state === 'completed') tabs.push({ id: 'report', label: 'Report' });
  tabs.push(
    { id: 'overview', label: 'Overview' },
    { id: 'plan', label: 'Plan' },
    { id: 'decisions', label: 'Decisions' },
    { id: 'stream', label: 'Stream' },
    { id: 'changes', label: 'Changes', count: run.files.length },
    { id: 'effort', label: 'Effort' },
    { id: 'issues', label: 'Issues', count: issueCount || undefined },
  );
  return tabs;
}

function SectionContent({
  run,
  session,
  active,
  uncommittedFilter,
  onTabChange,
  onOpenArtifact,
}: {
  run: Run;
  session: boolean;
  active: DetailTab;
  uncommittedFilter: UncommittedFilter | undefined;
  onTabChange: (tab: DetailTab) => void;
  onOpenArtifact: (target: 'report' | 'stream') => void;
}) {
  switch (active) {
    case 'chat':
      return <RunChat session={session} run={run} onChanges={() => onTabChange('changes')} />;
    case 'report':
      return <RunReport run={run} onOpenIssues={() => onTabChange('issues')} />;
    case 'overview':
      return <RunOverview run={run} onTabChange={onOpenArtifact} onOpenPlan={() => onTabChange('plan')} />;
    case 'plan':
      return <RunPlan run={run} />;
    case 'decisions':
      return <RunDecisions run={run} onOpen={onTabChange} />;
    case 'stream':
      return <RunStream run={run} />;
    case 'changes':
      return <RunChanges run={run} uncommittedFilter={uncommittedFilter} />;
    case 'effort':
      return <RunEffort run={run} />;
    case 'issues':
      return <RunIssues run={run} />;
  }
}

export function RunSections({
  run,
  session,
  tab,
  onTabChange,
  head,
  decision,
  uncommittedFilter,
}: {
  run: Run;
  session: boolean;
  tab: DetailTab;
  onTabChange: (tab: DetailTab) => void;
  head: ReactNode;
  decision: Decision | null;
  uncommittedFilter?: UncommittedFilter;
}) {
  const { issues } = useIssuesStore();
  const issueCount = issues.filter((issue) => issue.runId === run.id).length;
  const tabs = sectionTabs(run, tab === 'chat', issueCount);

  const fallback = run.agentOf ? 'chat' : 'overview';
  const active = tabs.some((item) => item.id === tab) ? tab : fallback;
  const artifactTarget = useRef<'report' | 'stream' | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (artifactTarget.current !== active) return;
    artifactTarget.current = null;
    contentRef.current?.scrollIntoView({ block: 'nearest' });
  }, [active, run.id]);
  return (
    <RunPanelFrame
      runId={run.id}
      head={head}
      tabs={tabs}
      active={active}
      onTabChange={onTabChange}
      fills={active === 'chat'}
      contentRef={contentRef}
      decision={decision}>
      <SectionContent
        run={run}
        session={session}
        active={active}
        uncommittedFilter={uncommittedFilter}
        onTabChange={onTabChange}
        onOpenArtifact={(target) => {
          artifactTarget.current = target;
          onTabChange(target);
        }}
      />
    </RunPanelFrame>
  );
}
