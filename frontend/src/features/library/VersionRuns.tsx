import { useState } from 'react';

import { Button, Dialog, Panel } from '@/ui';
import { HistoryEntryItem } from '@/features/project-history/HistoryEntryItem';
import { useUsage } from '@/features/usage-comparison/usage';
import { useRunsStore } from '@/store/runs';
import { useInsightsStore } from '@/store/insights';

export function VersionRuns({ name, version, onOpenRun }: { name: string; version: number; onOpenRun: (id: string) => void }) {
  const { runs } = useRunsStore();
  const { history } = useInsightsStore();
  const usage = useUsage();
  const [historyId, setHistoryId] = useState<string | null>(null);
  const records = usage.filter((row) => row.name === name && row.version === version);
  if (!records.length) return <p className="text-style-caption">No runs yet.</p>;
  return (
    <Panel as="details" padding="sm" className="text-style-caption">
      <summary className="cursor-pointer">
        Runs using v{version} · {records.length}
      </summary>
      <ul className="mt-2 max-h-60 divide-y divide-divider overflow-y-auto" aria-label="Version runs">
        {records.map(({ runId, day }) => {
          const run = runs.find((item) => item.id === runId);
          const entry = history.find((item) => item.runId === runId);
          return (
            <li key={runId} className="flex items-center gap-3 py-1.5">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  if (run) onOpenRun(runId);
                  else setHistoryId(runId);
                }}>
                {runId}
              </Button>
              <span className="min-w-0 flex-1 truncate text-text">{run?.title ?? entry?.title}</span>
              {!run && <span>History only</span>}
              <time dateTime={day}>{day}</time>
            </li>
          );
        })}
      </ul>
      <Dialog open={historyId !== null} title={`Run history · ${historyId ?? ''}`} onClose={() => setHistoryId(null)}>
        <ul>
          {history
            .filter((entry) => entry.runId === historyId)
            .map((entry) => (
              <HistoryEntryItem key={entry.id} entry={entry} run={undefined} onOpenRun={onOpenRun} />
            ))}
        </ul>
      </Dialog>
    </Panel>
  );
}
