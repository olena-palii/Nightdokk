import { useState } from 'react';
import type { DetailTab } from '@/domain/detailTabs';
import { listedTab, runsOnTab, type ListedTab } from '@/domain/listedRuns';
import type { Connection } from '@/domain/orchestratorRuns';
import { AgentsHeader } from '@/features/agents-frame/AgentsHeader';
import { AgentTabs } from '@/features/agents-frame/AgentTabs';
import { emptyMessage } from '@/features/agents-frame/emptyMessage';
import { ListSplit } from '@/features/list-split/ListSplit';
import { OpenedRun } from '@/features/orchestrator-run/OpenedRun';
import { useOrchestratorRunsStore } from '@/store/orchestratorRuns';
import { Button, TroubleNote } from '@/ui';
import { OrchestratorRunList } from './OrchestratorRunList';
import { StartRunDialog } from './StartRunDialog';

export interface OpenedRunPlace {
  runId: string | null;
  detailTab: DetailTab;
  open: (runId: string | null) => void;
  showTab: (tab: DetailTab) => void;
  openFullPage: () => void;
}

export interface OrchestratorRunsViewProps {
  tab: ListedTab;
  onTabChange: (tab: ListedTab) => void;
  opened: OpenedRunPlace;
  onStarted: (runId: string) => void;
}

function emptyText(connection: Connection, answered: boolean, tab: ListedTab, term: string): string {
  if (answered) return emptyMessage(tab, term);
  return connection === 'loading' ? 'Loading…' : 'The runs could not be loaded.';
}

export function OrchestratorRunsView({ tab, onTabChange, opened, onStarted }: OrchestratorRunsViewProps) {
  const { runId } = opened;
  const { connection, answered, runs } = useOrchestratorRunsStore();
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const term = query.trim().toLowerCase();
  const shown = runsOnTab(runs, tab, term);
  const countOn = (id: ListedTab) => (answered ? runs.filter((run) => listedTab(run) === id).length : undefined);

  return (
    <section aria-label="Agents" className="flex h-full min-h-0 flex-col">
      <AgentsHeader onCreate={() => setCreating(true)} runOpen={runId !== null} query={query} onQuery={setQuery} />
      <ListSplit
        header={
          <>
            <AgentTabs
              counts={{ requests: countOn('requests'), orchestrators: countOn('orchestrators'), done: countOn('done') }}
              value={tab}
              onChange={onTabChange}
            />
            {connection === 'offline' && (
              <TroubleNote tone="attention" label="Connection">
                No live connection to Nightdokk.{answered && ' This is the last list it sent.'}
              </TroubleNote>
            )}
          </>
        }
        listKey={tab}
        listLabel="Run list"
        emptyText={shown.length === 0 ? emptyText(connection, answered, tab, term) : null}
        list={<OrchestratorRunList runs={shown} tab={tab} selectedId={runId ?? undefined} onSelect={opened.open} />}
        resizeLabel="Resize run details"
        details={
          runId === null ? null : (
            <OpenedRun
              runId={runId}
              tab={opened.detailTab}
              onTabChange={opened.showTab}
              level={2}
              actions={
                <>
                  <Button variant="secondary" size="sm" className="no-split:hidden" onClick={opened.openFullPage}>
                    Full view
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => opened.open(null)} aria-label="Close run details">
                    Close
                  </Button>
                </>
              }
            />
          )
        }
      />
      <StartRunDialog
        open={creating}
        onStarted={(id) => {
          setCreating(false);
          onStarted(id);
        }}
        onClose={() => setCreating(false)}
      />
    </section>
  );
}
