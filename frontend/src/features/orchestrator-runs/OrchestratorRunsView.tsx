import { useState } from 'react';
import type { DetailTab } from '@/domain/detailTabs';
import { listedTab, runsOnTab } from '@/domain/listedRuns';
import type { Connection } from '@/domain/orchestratorRuns';
import type { AgentTab } from '@/domain/route';
import { AgentsHeader } from '@/features/agents-frame/AgentsHeader';
import { AgentTabs } from '@/features/agents-frame/AgentTabs';
import { emptyMessage } from '@/features/agents-frame/emptyMessage';
import { ConnectionNote } from '@/features/connection-note/ConnectionNote';
import { DetailActions } from '@/features/list-split/DetailActions';
import { ListSplit } from '@/features/list-split/ListSplit';
import { tabCounts } from '@/features/list-split/tabCounts';
import { useSearch } from '@/features/list-split/useSearch';
import { OpenedRun } from '@/features/orchestrator-run/OpenedRun';
import { useOrchestratorRunsStore } from '@/store/orchestratorRuns';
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
  tab: AgentTab;
  onTabChange: (tab: AgentTab) => void;
  opened: OpenedRunPlace;
  onStarted: (runId: string) => void;
}

function emptyText(connection: Connection, answered: boolean, tab: AgentTab, term: string): string {
  if (answered) return emptyMessage(tab, term);
  return connection === 'loading' ? 'Loading…' : 'The runs could not be loaded.';
}

export function OrchestratorRunsView({ tab, onTabChange, opened, onStarted }: OrchestratorRunsViewProps) {
  const { runId } = opened;
  const { connection, answered, runs } = useOrchestratorRunsStore();
  const { query, setQuery, term } = useSearch();
  const [creating, setCreating] = useState(false);
  const shown = runsOnTab(runs, tab, term);
  const countOn = tabCounts(answered ? runs : null, listedTab);

  return (
    <section aria-label="Agents" className="flex h-full min-h-0 flex-col">
      <AgentsHeader onCreate={() => setCreating(true)} runOpen={runId !== null} query={query} onQuery={setQuery} />
      <ListSplit
        header={
          <>
            <AgentTabs
              counts={{
                requests: countOn('requests'),
                ready: countOn('ready'),
                orchestrators: countOn('orchestrators'),
                done: countOn('done'),
              }}
              value={tab}
              onChange={onTabChange}
            />
            {connection === 'offline' && <ConnectionNote last={answered ? 'list' : null} />}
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
              actions={<DetailActions name="run" onOpenFullPage={opened.openFullPage} onClose={() => opened.open(null)} />}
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
