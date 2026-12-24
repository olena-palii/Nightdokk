import { useState, type FocusEvent } from 'react';
import {
  holdOrder,
  needsYouCount,
  RUN_FILTERS,
  RUN_SORTS,
  visibleRuns,
  type RunFilter,
  type RunSort,
  type RunsQuery,
} from '@/domain/orchestratorRuns';
import { useOrchestratorRunsStore } from '@/store/orchestratorRuns';
import { Button, Chip, EmptyState, PageHeader, Select, Tabs } from '@/ui';
import { RunsTable } from './RunsTable';
import { StartRunDialog } from './StartRunDialog';

const FILTER_LABELS: Record<RunFilter, string> = { all: 'All', 'needs-you': 'Needs you', running: 'In progress', finished: 'Finished' };
const SORT_LABELS: Record<RunSort, string> = { 'needs-you': 'Needs you first', newest: 'Newest first', tokens: 'Most tokens' };

export interface RunsListPageProps {
  query: RunsQuery;
  onQueryChange: (query: RunsQuery) => void;
}

function Notice({ connection }: { connection: 'loading' | 'offline' }) {
  return (
    <p role="status" className="mb-3 border rounded-panel border-border bg-surface-muted px-3 py-2 text-style-body">
      {connection === 'offline'
        ? 'No live connection to Nightdokk. The list is the last one received, and no run is shown as running.'
        : 'Loading runs…'}
    </p>
  );
}

export function RunsListPage({ query, onQueryChange }: RunsListPageProps) {
  const { connection, runs, start } = useOrchestratorRunsStore();
  const [starting, setStarting] = useState(false);
  const [held, setHeld] = useState<readonly string[] | null>(null);
  const needYou = needsYouCount(runs);
  const sorted = visibleRuns(runs, query);
  const rows = held === null ? sorted : holdOrder(held, sorted);

  const release = (event: FocusEvent<HTMLElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setHeld(null);
  };

  return (
    <section aria-label="Agents" className="flex h-full min-h-0 flex-col">
      <PageHeader
        title="Agents"
        actions={
          <>
            <Button variant="primary" onClick={() => setStarting(true)}>
              Start a run
            </Button>
            {RUN_FILTERS.map((filter) => (
              <Chip key={filter} selected={query.filter === filter} onClick={() => onQueryChange({ ...query, filter })}>
                {FILTER_LABELS[filter]}
              </Chip>
            ))}
            <Select
              aria-label="Sort runs"
              value={query.sort}
              options={RUN_SORTS.map((sort) => ({ value: sort, label: SORT_LABELS[sort] }))}
              onChange={(sort) => onQueryChange({ ...query, sort })}
            />
          </>
        }
      />
      <Tabs
        label="Agents view sections"
        tabs={[{ id: 'orchestrators', label: 'Orchestrators', count: needYou, tone: 'attention' }]}
        value="orchestrators"
        onChange={() => undefined}
      />
      <StartRunDialog
        open={starting}
        onClose={() => setStarting(false)}
        onStart={async (task, tags) => {
          await start(task, tags);
          onQueryChange({ ...query, filter: 'all' });
        }}
      />
      {connection === 'live' ? null : <Notice connection={connection} />}
      <div
        className="mt-3 min-h-0 flex-1 overflow-auto border rounded-panel border-border bg-surface-elevated"
        onMouseEnter={() => setHeld(sorted.map((run) => run.id))}
        onMouseLeave={(event) => {
          if (!event.currentTarget.contains(document.activeElement)) setHeld(null);
        }}
        onFocus={() => setHeld((current) => current ?? sorted.map((run) => run.id))}
        onBlur={release}>
        {rows.length === 0 ? (
          <EmptyState>{connection === 'loading' ? 'Loading…' : 'No runs match.'}</EmptyState>
        ) : (
          <RunsTable runs={rows} connection={connection} query={query} />
        )}
      </div>
    </section>
  );
}
