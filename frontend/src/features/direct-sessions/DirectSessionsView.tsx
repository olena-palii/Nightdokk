import { listedSessionKind, listedSessionTab, sessionsOnTab, type ListedSessionKind } from '@/domain/listedSessions';
import type { SessionTab } from '@/domain/route';
import type { SessionDetailTab } from '@/domain/sessionAddress';
import { ConnectionNote } from '@/features/connection-note/ConnectionNote';
import { DetailActions } from '@/features/list-split/DetailActions';
import { ListSplit } from '@/features/list-split/ListSplit';
import { tabCounts } from '@/features/list-split/tabCounts';
import { useSearch } from '@/features/list-split/useSearch';
import { ChoiceChips } from '@/features/review-cost-parts/ChoiceChips';
import { useKindFilter } from '@/features/sessions/useKindFilter';
import { useSessionsStore, type SessionsStore } from '@/store/sessions';
import { Input, PageHeader, Tabs } from '@/ui';
import { OpenedSession } from './OpenedSession';
import { SessionList } from './SessionList';

export interface OpenedSessionPlace {
  sessionId: string | null;
  detailTab: SessionDetailTab;
  open: (sessionId: string | null) => void;
  showTab: (tab: SessionDetailTab) => void;
  openFullPage: () => void;
}

export interface DirectSessionsViewProps {
  tab: SessionTab;
  onTabChange: (tab: SessionTab) => void;
  opened: OpenedSessionPlace;
  onOpenRun: (runId: string) => void;
}

const KINDS: readonly { value: ListedSessionKind; label: string }[] = [
  { value: 'working', label: 'Internal' },
  { value: 'orchestrator', label: 'Orchestrator' },
];

function emptyText({ answered, connection }: SessionsStore, tab: SessionTab, term: string): string {
  if (!answered) return connection === 'offline' ? 'The sessions could not be loaded.' : 'Loading…';
  return term ? 'No matching sessions. Try another ID, branch or title.' : `No ${tab} sessions of this kind.`;
}

export function DirectSessionsView({ tab, onTabChange, opened, onOpenRun }: DirectSessionsViewProps) {
  const store = useSessionsStore();
  const { connection, answered, sessions } = store;
  const { query, setQuery, term } = useSearch();
  const { sessionId } = opened;
  const open = sessions.find(({ id }) => id === sessionId);
  const [kind, setKind] = useKindFilter<ListedSessionKind>(
    open ? { id: open.id, kind: listedSessionKind(open) } : null,
    'working',
    () => true,
  );
  const chosen = sessions.filter((session) => listedSessionKind(session) === kind);
  const shown = sessionsOnTab(chosen, tab, term);
  const countOn = tabCounts(answered ? chosen : null, listedSessionTab);

  return (
    <section aria-label="Sessions" className="flex h-full min-h-0 flex-col">
      <PageHeader
        title="Sessions"
        actionsClassName={sessionId === null ? undefined : 'max-sm:hidden'}
        actions={
          <Input
            type="search"
            className="w-60 max-w-full min-w-0 shrink"
            aria-label="Filter sessions"
            placeholder="Search sessions or branches…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        }
      />
      <ListSplit
        header={
          <div className="shrink-0 space-y-3">
            <Tabs
              label="Sessions view sections"
              tabs={[
                { id: 'active', label: 'Active', count: countOn('active') },
                { id: 'archived', label: 'Archived', count: countOn('archived') },
              ]}
              value={tab}
              onChange={onTabChange}
            />
            <ChoiceChips label="Kind of session" options={KINDS} value={kind} onChange={setKind} />
            {connection === 'offline' && <ConnectionNote last={answered ? 'list' : null} />}
          </div>
        }
        listKey={tab}
        listLabel="Session list"
        emptyText={shown.length === 0 ? emptyText(store, tab, term) : null}
        list={<SessionList sessions={shown} tab={tab} selectedId={sessionId ?? undefined} onSelect={opened.open} onOpenRun={onOpenRun} />}
        resizeLabel="Resize session details"
        details={
          sessionId === null ? null : (
            <OpenedSession
              sessionId={sessionId}
              tab={opened.detailTab}
              onTabChange={opened.showTab}
              level={2}
              actions={<DetailActions name="session" onOpenFullPage={opened.openFullPage} onClose={() => opened.open(null)} />}
            />
          )
        }
      />
    </section>
  );
}
