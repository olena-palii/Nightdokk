import { useState } from 'react';
import { byAttention, runStatus } from '@/domain/format';
import { runTab } from '@/domain/attention';
import type { AgentTab } from '@/domain/route';
import { workingRuns } from '@/domain/runCounts';

import type { Run } from '@/domain/types';
import { AgentsHeader } from '@/features/agents-frame/AgentsHeader';
import { AgentTabs } from '@/features/agents-frame/AgentTabs';
import { emptyMessage } from '@/features/agents-frame/emptyMessage';
import { NewRunDialog } from '@/features/new-run/NewRunDialog';
import { RunSplit } from './RunSplit';
import type { DetailTab } from '@/domain/detailTabs';
import { byFinish } from '@/domain/runDays';
import { useVisibleRuns } from '@/store/visibleRuns';
import { useAttention } from '@/store/attention';
import { initialFullTab } from './RunSections';

export interface AgentsViewProps {
  tab: AgentTab;
  selectedRunId: string | null;
  detailTab: DetailTab;
  onTabChange: (tab: AgentTab) => void;
  onSelectRun: (runId: string | null, tab?: DetailTab) => void;
  onDetailTabChange: (tab: DetailTab) => void;
  onOpenFullPage: (runId: string) => void;
  onOpenSetup: () => void;
}

type AttentionLists = Record<'requests' | 'ready', readonly Run[]>;

interface RunFilter {
  tab: AgentTab;
  term: string;
  selectedRunId: string | null;
}

function listRuns(runs: readonly Run[], attention: AttentionLists, { tab, term, selectedRunId }: RunFilter) {
  const matches = (run: Run) => [run.id, run.title, run.branch, runStatus(run).label].some((value) => value.toLowerCase().includes(term));
  const waiting = tab === 'requests' || tab === 'ready';
  const listed = waiting ? [...attention[tab]] : workingRuns(runs);
  const inTab = listed.sort(byAttention).filter((run) => (waiting || runTab(run) === tab) && matches(run));
  return {
    displayedRuns: tab === 'done' ? inTab.sort(byFinish) : inTab,
    selectedRun: (waiting ? listed : runs).find((run) => run.id === selectedRunId) ?? null,
  };
}

export function AgentsView({
  tab,
  selectedRunId,
  detailTab,
  onTabChange,
  onSelectRun,
  onDetailTabChange,
  onOpenFullPage,
  onOpenSetup,
}: AgentsViewProps) {
  const { visibleRuns, startRun } = useVisibleRuns();
  const attention = useAttention();

  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [uncommittedRunId, setUncommittedRunId] = useState<string | null>(null);
  const filter = { tab, term: query.trim().toLowerCase(), selectedRunId };
  const { displayedRuns, selectedRun } = listRuns(visibleRuns, attention, filter);
  const listedTabs = workingRuns(visibleRuns).map(runTab);
  const countOn = (id: AgentTab) => listedTabs.filter((listed) => listed === id).length;

  const counts: Record<AgentTab, number> = {
    requests: attention.requests.length,
    ready: attention.ready.length,
    orchestrators: countOn('orchestrators'),
    done: countOn('done'),
  };

  const selectRun = (runId: string | null) => {
    if (runId !== selectedRunId) setUncommittedRunId(null);
    const run = displayedRuns.find((item) => item.id === runId);
    if (tab === 'ready') onSelectRun(runId, 'report');
    else if (tab === 'requests' && run) onSelectRun(runId, initialFullTab(run));
    else onSelectRun(runId);
  };

  return (
    <section aria-label="Agents" className="flex h-full min-h-0 flex-col">
      <AgentsHeader
        onOpenSetup={onOpenSetup}
        onCreate={() => setCreating(true)}
        runOpen={selectedRun !== null}
        query={query}
        onQuery={setQuery}
      />

      <RunSplit
        header={
          <AgentTabs
            counts={counts}
            value={tab}
            onChange={(tab) => {
              setUncommittedRunId(null);
              onTabChange(tab);
            }}
          />
        }
        listKey={tab}
        runs={displayedRuns}
        emptyText={emptyMessage(tab, filter.term)}
        days={tab === 'done'}
        selectedRun={selectedRun}
        session={(tab === 'requests' || tab === 'ready') && selectedRun?.kind === 'job'}
        detailTab={detailTab}
        onDetailTabChange={onDetailTabChange}
        uncommittedRunId={uncommittedRunId}
        onUncommittedRunIdChange={setUncommittedRunId}
        onSelect={selectRun}
        onSelectRun={onSelectRun}
        onOpenFullPage={onOpenFullPage}
      />
      <NewRunDialog
        open={creating}
        onClose={() => setCreating(false)}
        onCreate={(input) => {
          setCreating(false);
          onSelectRun(startRun(input));
        }}
      />
    </section>
  );
}
