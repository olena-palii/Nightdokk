import { useState } from 'react';
import { byAttention, runStatus } from '@/domain/format';
import { runTab } from '@/domain/attention';
import type { AgentTab } from '@/domain/route';
import { workingRuns } from '@/domain/runCounts';

import type { Run } from '@/domain/types';
import { Plus } from 'lucide-react';
import { NewRunDialog } from '@/features/new-run/NewRunDialog';
import { Button, Input, PageHeader, Tabs, type TabItem } from '@/ui';
import { RunSplit } from './RunSplit';
import { listLayout } from './RunTable';
import type { DetailTab } from '@/domain/detailTabs';
import { runAgent } from '@/domain/runAgents';
import { byFinish } from '@/domain/runDays';
import { useRunsStore } from '@/store/runs';
import { useProjectsStore } from '@/store/projects';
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
}

type AttentionLists = Record<'requests' | 'ready', readonly Run[]>;

interface RunFilter {
  tab: AgentTab;
  term: string;
  selectedRunId: string | null;
}

function listRuns(runs: readonly Run[], attention: AttentionLists, { tab, term, selectedRunId }: RunFilter) {
  const matches = (run: Run) =>
    [runAgent(run).name, run.id, run.title, run.branch, runStatus(run).label].some((value) => value.toLowerCase().includes(term));
  const waiting = tab === 'requests' || tab === 'ready';
  const listed = waiting ? [...attention[tab]] : workingRuns(runs);
  const inTab = listed.sort(byAttention).filter((run) => (waiting || runTab(run) === tab) && matches(run));
  return {
    displayedRuns: tab === 'done' ? inTab.sort(byFinish) : inTab,
    selectedRun: (waiting ? listed : runs).find((run) => run.id === selectedRunId) ?? null,
  };
}

function emptyMessage({ tab, term }: RunFilter): string {
  if (tab === 'requests') return term ? 'No matching requests.' : 'No runs are waiting for your input.';
  if (tab === 'ready') return term ? 'No matching pull requests.' : 'No pull requests are awaiting your review.';
  if (tab === 'done') return term ? 'No matching finished runs.' : 'No runs have finished yet.';
  return term ? 'No matching runs. Try another ID, branch or title.' : 'No agents are working right now.';
}

function AgentsHeader({
  onCreate,
  runOpen,
  query,
  onQuery,
}: {
  onCreate: () => void;
  runOpen: boolean;
  query: string;
  onQuery: (query: string) => void;
}) {
  return (
    <PageHeader
      title="Agents"
      actionsClassName={runOpen ? 'max-sm:hidden lg:flex-nowrap' : 'lg:flex-nowrap'}
      actions={
        <>
          <Button variant="primary" size="sm" aria-haspopup="dialog" onClick={onCreate}>
            <Plus size={14} aria-hidden="true" /> Create new
          </Button>
          <Input
            type="search"
            className="w-60 max-w-full min-w-0 shrink"
            aria-label="Filter runs"
            placeholder="Search runs, agents or branches…"
            value={query}
            onChange={(event) => onQuery(event.target.value)}
          />
        </>
      }
    />
  );
}

export function AgentsView({
  tab,
  selectedRunId,
  detailTab,
  onTabChange,
  onSelectRun,
  onDetailTabChange,
  onOpenFullPage,
}: AgentsViewProps) {
  const { runs, startRun } = useRunsStore();
  const { isProjectVisible } = useProjectsStore();
  const attention = useAttention();

  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [uncommittedRunId, setUncommittedRunId] = useState<string | null>(null);
  const projectRuns = runs.filter((run) => isProjectVisible(run.projectId));
  const filter = { tab, term: query.trim().toLowerCase(), selectedRunId };
  const { displayedRuns, selectedRun } = listRuns(projectRuns, attention, filter);
  const listedTabs = workingRuns(projectRuns).map(runTab);
  const countOn = (id: AgentTab) => listedTabs.filter((listed) => listed === id).length;
  const layout = listLayout(false, selectedRun !== null, tab === 'done');

  const tabs: readonly TabItem<AgentTab>[] = [
    { id: 'requests', label: 'Requests', count: attention.requests.length, tone: 'attention' },
    { id: 'ready', label: 'Ready for review', shortLabel: 'Ready', count: attention.ready.length, tone: 'review' },
    { id: 'orchestrators', label: 'Running', count: countOn('orchestrators') },
    { id: 'done', label: 'Done', count: countOn('done') },
  ];

  const selectRun = (runId: string | null) => {
    if (runId !== selectedRunId) setUncommittedRunId(null);
    const run = displayedRuns.find((item) => item.id === runId);
    if (tab === 'ready') onSelectRun(runId, 'report');
    else if (tab === 'requests' && run) onSelectRun(runId, initialFullTab(run));
    else onSelectRun(runId);
  };

  return (
    <section aria-label="Agents" className="flex h-full min-h-0 flex-col">
      <AgentsHeader onCreate={() => setCreating(true)} runOpen={selectedRun !== null} query={query} onQuery={setQuery} />

      <RunSplit
        header={
          <div className="@container shrink-0">
            <Tabs
              label="Agents view sections"
              tabs={tabs}
              value={tab}
              onChange={(tab) => {
                setUncommittedRunId(null);
                onTabChange(tab);
              }}
              className="flex-wrap @max-[34rem]:gap-0 @max-[34rem]:[&>button]:gap-1 @max-[34rem]:[&>button]:px-1 @max-[34rem]:[&>button>span:last-child]:px-1 @max-[26rem]:[&>button]:flex-col @max-[26rem]:[&>button]:justify-end @max-[26rem]:[&>button]:gap-0.5"
            />
          </div>
        }
        listKey={tab}
        runs={displayedRuns}
        emptyText={emptyMessage(filter)}
        layout={layout}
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
