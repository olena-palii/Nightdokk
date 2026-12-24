import { useState } from 'react';
import { byAttention, hasWorktree, runSource, runStatus, type RunSourceFilter } from '@/domain/format';
import { runTab } from '@/domain/attention';
import type { AgentTab } from '@/domain/route';
import { isListedRun, runCounts } from '@/domain/runCounts';
import { DEFAULT_RUN_SOURCES, RunSourcesMenu, type RunSourceVisibility } from '@/features/run-sources/RunSourcesMenu';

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
  sources: RunSourceVisibility;
  selectedRunId: string | null;
}

function countBySource(runs: readonly Run[]): Record<RunSourceFilter, number> {
  const counts: Record<RunSourceFilter, number> = { working: 0, external: 0, manager: 0, blind_test: 0 };
  for (const run of runs) {
    if (isListedRun(run) || hasWorktree(run)) counts[runSource(run)] += 1;
  }
  return counts;
}

function listRuns(runs: readonly Run[], attention: AttentionLists, { tab, term, sources, selectedRunId }: RunFilter) {
  const matches = (...values: string[]) => values.some((value) => value.toLowerCase().includes(term));
  const visibleRuns = runs.filter((run) => sources[runSource(run)]).sort(byAttention);
  const filteredRuns = visibleRuns.filter(
    (run) => isListedRun(run) && runTab(run) === tab && matches(runAgent(run).name, run.id, run.title, run.branch, runStatus(run).label),
  );
  const sessionRuns = visibleRuns.filter(hasWorktree);
  const filteredSessions = sessionRuns.filter((run) =>
    matches(runAgent(run).name, run.id, run.title, run.branch, run.worktree, runStatus(run).label),
  );
  if (tab === 'requests' || tab === 'ready') {
    const waiting = [...attention[tab]].sort(byAttention);
    return {
      displayedRuns: waiting.filter((run) => matches(runAgent(run).name, run.id, run.title, run.branch, runStatus(run).label)),
      selectedRun: waiting.find((run) => run.id === selectedRunId) ?? null,
    };
  }
  const sessions = tab === 'sessions';
  return {
    displayedRuns: sessions ? filteredSessions : tab === 'done' ? filteredRuns.sort(byFinish) : filteredRuns,
    selectedRun: (sessions ? sessionRuns : visibleRuns).find((run) => run.id === selectedRunId) ?? null,
  };
}

function emptyMessage({ tab, term }: RunFilter): string {
  if (tab === 'requests') return term ? 'No matching requests.' : 'No runs are waiting for your input.';
  if (tab === 'ready') return term ? 'No matching pull requests.' : 'No pull requests are awaiting your review.';
  if (tab === 'sessions') {
    return term ? 'No matching sessions. Try another ID, branch or path.' : 'No sessions match the current project filter.';
  }
  if (tab === 'done') return term ? 'No matching finished runs.' : 'No runs have finished yet.';
  return term ? 'No matching runs. Try another ID, branch or title.' : 'No agents are working right now.';
}

function AgentsHeader({
  onCreate,
  runOpen,
  query,
  sources,
  sourceCounts,
  onQuery,
  onSources,
}: {
  onCreate: () => void;
  runOpen: boolean;
  query: string;
  sources: RunSourceVisibility;
  sourceCounts: Record<RunSourceFilter, number>;
  onQuery: (query: string) => void;
  onSources: (sources: RunSourceVisibility) => void;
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
          <RunSourcesMenu value={sources} counts={sourceCounts} onChange={onSources} />
          <Input
            type="search"
            className="w-60 max-w-full min-w-0 shrink"
            aria-label="Filter runs and sessions"
            placeholder="Search runs, agents or paths…"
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
  const sessions = tab === 'sessions';
  const attention = useAttention();

  const [query, setQuery] = useState('');
  const [sources, setSources] = useState<RunSourceVisibility>(DEFAULT_RUN_SOURCES);
  const [creating, setCreating] = useState(false);
  const [uncommittedRunId, setUncommittedRunId] = useState<string | null>(null);
  const projectRuns = runs.filter((run) => isProjectVisible(run.projectId));
  const sourceCounts = countBySource(projectRuns);
  const filter = { tab, term: query.trim().toLowerCase(), sources, selectedRunId };
  const { displayedRuns, selectedRun } = listRuns(projectRuns, attention, filter);
  const counts = runCounts(projectRuns.filter((run) => sources[runSource(run)]));
  const listedTabs = projectRuns.filter((run) => sources[runSource(run)] && isListedRun(run)).map(runTab);
  const countOn = (id: AgentTab) => listedTabs.filter((listed) => listed === id).length;
  const layout = listLayout(sessions, selectedRun !== null, tab === 'done');

  const tabs: readonly TabItem<AgentTab>[] = [
    { id: 'requests', label: 'Requests', count: attention.requests.length, tone: 'attention' },
    { id: 'ready', label: 'Ready for review', shortLabel: 'Ready', count: attention.ready.length, tone: 'review' },
    { id: 'orchestrators', label: 'Running', count: countOn('orchestrators') },
    { id: 'done', label: 'Done', count: countOn('done') },
    {
      id: 'sessions',
      label: 'Sessions',
      count: counts.sessions,
    },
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
      <AgentsHeader
        onCreate={() => setCreating(true)}
        runOpen={selectedRun !== null}
        query={query}
        sources={sources}
        sourceCounts={sourceCounts}
        onQuery={setQuery}
        onSources={setSources}
      />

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
        session={sessions || ((tab === 'requests' || tab === 'ready') && selectedRun?.kind === 'job')}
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
