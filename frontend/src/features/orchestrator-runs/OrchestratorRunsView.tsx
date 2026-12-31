import { useState } from 'react';
import { listedTab, runsOnTab, type ListedTab } from '@/domain/listedRuns';
import type { Connection } from '@/domain/orchestratorRuns';
import { AgentsHeader } from '@/features/agents-frame/AgentsHeader';
import { AgentTabs } from '@/features/agents-frame/AgentTabs';
import { emptyMessage } from '@/features/agents-frame/emptyMessage';
import { ListSplit } from '@/features/list-split/ListSplit';
import { useOrchestratorRunsStore } from '@/store/orchestratorRuns';
import { TroubleNote } from '@/ui';
import { OrchestratorRunList } from './OrchestratorRunList';

export interface OrchestratorRunsViewProps {
  tab: ListedTab;
  onTabChange: (tab: ListedTab) => void;
}

function emptyText(connection: Connection, answered: boolean, tab: ListedTab, term: string): string {
  if (answered) return emptyMessage(tab, term);
  return connection === 'loading' ? 'Loading…' : 'The runs could not be loaded.';
}

export function OrchestratorRunsView({ tab, onTabChange }: OrchestratorRunsViewProps) {
  const { connection, answered, runs } = useOrchestratorRunsStore();
  const [query, setQuery] = useState('');
  const term = query.trim().toLowerCase();
  const shown = runsOnTab(runs, tab, term);
  const countOn = (id: ListedTab) => (answered ? runs.filter((run) => listedTab(run) === id).length : undefined);

  return (
    <section aria-label="Agents" className="flex h-full min-h-0 flex-col">
      <AgentsHeader runOpen={false} query={query} onQuery={setQuery} />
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
        list={<OrchestratorRunList runs={shown} tab={tab} />}
        resizeLabel="Resize run details"
        details={null}
      />
    </section>
  );
}
