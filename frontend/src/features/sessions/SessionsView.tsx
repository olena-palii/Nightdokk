import { ListFilter, Plus } from 'lucide-react';
import { useRef, useState } from 'react';
import type { DetailTab } from '@/domain/detailTabs';
import { byAttention, runStatus } from '@/domain/format';
import type { SessionTab } from '@/domain/route';
import { byFinish } from '@/domain/runDays';
import { sessionKind, sessionTab, type SessionKind } from '@/domain/sessions';
import type { Run } from '@/domain/types';
import { RunSplit } from '@/features/agents/RunSplit';
import { NewRunDialog } from '@/features/new-run/NewRunDialog';
import { useProjectsStore } from '@/store/projects';
import { useRunsStore } from '@/store/runs';
import { Button, Chip, Input, PageHeader, Popover, Tabs, type TabItem } from '@/ui';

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

const KINDS: readonly { id: SessionKind; label: string }[] = [
  { id: 'working', label: 'Started in Nightdokk' },
  { id: 'external', label: 'Started outside Nightdokk' },
  { id: 'blind_test', label: 'Blind tests' },
];

type KindFilter = Record<SessionKind, boolean>;

const USUAL_KINDS: KindFilter = { working: true, external: true, blind_test: false };

function emptyMessage(term: string, shown: KindFilter, tab: SessionTab): string {
  if (!Object.values(shown).some(Boolean)) return 'Choose at least one kind of session.';
  if (term) return 'No matching sessions. Try another ID, branch or path.';
  return tab === 'archived' ? 'No archived sessions of the chosen kinds.' : 'No active sessions of the chosen kinds.';
}

function matches(run: Run, term: string): boolean {
  return [run.id, run.title, run.branch, run.worktree, runStatus(run).label].some((value) => value.toLowerCase().includes(term));
}

interface KindFilterProps {
  shown: KindFilter;
  runs: readonly Run[];
  onChange: (next: KindFilter) => void;
}

function KindMenu(props: KindFilterProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const changed = KINDS.some(({ id }) => props.shown[id] !== USUAL_KINDS[id]);
  return (
    <div className="pt-3">
      <Chip ref={trigger} selected={changed} aria-haspopup="true" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ListFilter size={14} aria-hidden /> Filter{changed && ': changed'}
      </Chip>
      <Popover open={open} anchor={trigger} onClose={() => setOpen(false)} aria-label="Kinds of session" className="px-3 pb-3">
        <KindChips {...props} />
      </Popover>
    </div>
  );
}

function KindChips({ shown, runs, onChange }: KindFilterProps) {
  return (
    <div role="group" aria-label="Kinds of session" className="flex flex-wrap gap-2 pt-3">
      {KINDS.map(({ id, label }) => (
        <Chip key={id} selected={shown[id]} onClick={() => onChange({ ...shown, [id]: !shown[id] })}>
          {label}
          <span className="tabular-nums">{runs.filter((run) => sessionKind(run) === id).length}</span>
        </Chip>
      ))}
    </div>
  );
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
  const { runs, startRun } = useRunsStore();
  const { isProjectVisible } = useProjectsStore();
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState<KindFilter>(USUAL_KINDS);
  const [creating, setCreating] = useState(false);
  const [uncommittedRunId, setUncommittedRunId] = useState<string | null>(null);

  const sessions = runs.filter((run) => isProjectVisible(run.projectId) && sessionKind(run) !== null);
  const chosen = sessions.filter((run) => {
    const kind = sessionKind(run);
    return kind !== null && shown[kind];
  });
  const inTab = (id: SessionTab) => chosen.filter((run) => sessionTab(run) === id);
  const term = query.trim().toLowerCase();
  const displayedRuns = inTab(tab)
    .filter((run) => matches(run, term))
    .sort(tab === 'archived' ? byFinish : byAttention);
  const selectedRun = sessions.find((run) => run.id === selectedRunId) ?? null;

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
            <KindMenu shown={shown} runs={sessions.filter((run) => sessionTab(run) === tab)} onChange={setShown} />
          </div>
        }
        listKey={tab}
        runs={displayedRuns}
        emptyText={emptyMessage(term, shown, tab)}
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
          setShown((previous) => ({ ...previous, working: true }));
          onCreated(startRun(input));
        }}
      />
    </section>
  );
}
