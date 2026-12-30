import { Plus } from 'lucide-react';
import { useState } from 'react';
import type { DetailTab } from '@/domain/detailTabs';
import { byAttention, runStatus } from '@/domain/format';
import type { SessionTab } from '@/domain/route';
import { byFinish } from '@/domain/runDays';
import { sessionKind, sessionTab, type SessionKind } from '@/domain/sessions';
import type { Run } from '@/domain/types';
import { RunSplit } from '@/features/agents/RunSplit';
import { NewRunDialog } from '@/features/new-run/NewRunDialog';
import { ChoiceChips } from '@/features/review-cost-parts/ChoiceChips';
import { useVisibleRuns } from '@/store/visibleRuns';
import { Button, Input, PageHeader, Tabs, type TabItem } from '@/ui';

export interface SessionsViewProps {
  tab: SessionTab;
  selectedRunId: string | null;
  detailTab: DetailTab;
  onTabChange: (tab: SessionTab) => void;
  onSelectRun: (runId: string | null, tab?: DetailTab) => void;
  onDetailTabChange: (tab: DetailTab) => void;
  onOpenFullPage: (runId: string) => void;
  onCreated: (runId: string) => void;
}

type SessionFilter = SessionKind | 'all';

const FILTERS: readonly { value: SessionFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'working', label: 'Internal' },
  { value: 'external', label: 'External' },
  { value: 'blind_test', label: 'Blind tests' },
  { value: 'orchestrator', label: 'Orchestrator' },
];

function emptyMessage(term: string, filter: SessionFilter, tab: SessionTab): string {
  if (term) return 'No matching sessions. Try another ID, branch or path.';
  return `No ${tab} sessions${filter === 'all' ? '' : ' of this kind'}.`;
}

function matches(run: Run, term: string): boolean {
  return [run.id, run.title, run.branch, run.worktree, run.agentOf?.runId ?? '', runStatus(run).label].some((value) =>
    value.toLowerCase().includes(term),
  );
}

function useSessionFilter(openRun: Run | null) {
  const openKind = openRun && sessionKind(openRun);
  const openId = openRun?.id;
  const [filter, setFilter] = useState<SessionFilter>(openKind ?? 'working');
  const [seenId, setSeenId] = useState(openId);
  if (seenId !== openId) {
    setSeenId(openId);
    if (openKind && (filter !== 'all' || openKind === 'orchestrator')) setFilter(openKind);
  }
  return [filter, setFilter] as const;
}

export function SessionsView({
  tab,
  selectedRunId,
  detailTab,
  onTabChange,
  onSelectRun,
  onDetailTabChange,
  onOpenFullPage,
  onCreated,
}: SessionsViewProps) {
  const { visibleRuns, visibleAgentSessions, startRun } = useVisibleRuns();
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [uncommittedRunId, setUncommittedRunId] = useState<string | null>(null);

  const sessions = [...visibleRuns, ...visibleAgentSessions].filter((run) => sessionKind(run) !== null);
  const selectedRun = sessions.find((run) => run.id === selectedRunId) ?? null;
  const [filter, setFilter] = useSessionFilter(selectedRun);
  const chosen = sessions.filter((run) => (filter === 'all' ? sessionKind(run) !== 'orchestrator' : sessionKind(run) === filter));
  const inTab = (id: SessionTab) => chosen.filter((run) => sessionTab(run) === id);
  const term = query.trim().toLowerCase();
  const displayedRuns = inTab(tab)
    .filter((run) => matches(run, term))
    .sort(tab === 'archived' ? byFinish : byAttention);

  const tabs: readonly TabItem<SessionTab>[] = [
    { id: 'active', label: 'Active', count: inTab('active').length },
    { id: 'archived', label: 'Archived', count: inTab('archived').length },
  ];

  const selectRun = (runId: string | null) => {
    if (runId !== selectedRunId) setUncommittedRunId(null);
    onSelectRun(runId);
  };

  return (
    <section aria-label="Sessions" className="flex h-full min-h-0 flex-col">
      <PageHeader
        title="Sessions"
        actionsClassName={selectedRun ? 'max-sm:hidden lg:flex-nowrap' : 'lg:flex-nowrap'}
        actions={
          <>
            <Button variant="primary" size="sm" aria-haspopup="dialog" onClick={() => setCreating(true)}>
              <Plus size={14} aria-hidden="true" /> Create new
            </Button>
            <Input
              type="search"
              className="w-60 max-w-full min-w-0 shrink"
              aria-label="Filter sessions"
              placeholder="Search sessions, branches or paths…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </>
        }
      />

      <RunSplit
        header={
          <div className="shrink-0">
            <Tabs
              label="Sessions view sections"
              tabs={tabs}
              value={tab}
              onChange={(next) => {
                setUncommittedRunId(null);
                onTabChange(next);
              }}
            />
            <div className="pt-3">
              <ChoiceChips label="Kind of session" options={FILTERS} value={filter} onChange={setFilter} />
            </div>
          </div>
        }
        listKey={tab}
        runs={displayedRuns}
        emptyText={emptyMessage(term, filter, tab)}
        sessions
        days={tab === 'archived'}
        selectedRun={selectedRun}
        session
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
        only="job"
        onClose={() => setCreating(false)}
        onCreate={(input) => {
          setCreating(false);
          setQuery('');
          if (filter !== 'all') setFilter('working');
          onCreated(startRun(input));
        }}
      />
    </section>
  );
}
