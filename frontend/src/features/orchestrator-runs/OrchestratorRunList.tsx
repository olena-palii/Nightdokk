import { finishDay, listedSignal, listedStages, listedStatus, localDay, shortId } from '@/domain/listedRuns';
import type { ListedRun } from '@/domain/orchestratorRuns';
import type { AgentTab } from '@/domain/route';
import { RowTitle } from '@/features/row-list/RowTitle';
import { StateIcon } from '@/features/row-parts/StateIcon';
import { StagesCell, StatusText } from '@/features/run-list/rowCells';
import { RunTable } from '@/features/run-list/RunTable';
import { TimeCell } from '@/features/time-tokens/TimeCell';
import { useNow } from '@/ui';

export interface OrchestratorRunListProps {
  runs: readonly ListedRun[];
  tab: AgentTab;
  selectedId: string | undefined;
  onSelect: (id: string) => void;
}

export function OrchestratorRunList({ runs, tab, selectedId, onSelect }: OrchestratorRunListProps) {
  const now = useNow();
  return (
    <RunTable
      rows={runs}
      nameLabel="Run"
      timeLabel="Time · Tokens"
      cells={{
        state: (run) => <StateIcon {...listedSignal(run)} />,
        id: (run) => <span title={run.id}>{shortId(run.id)}</span>,
        name: (run) => (
          <div className="run-row-name">
            <RowTitle title={run.title} onSelect={() => onSelect(run.id)} />
          </div>
        ),
        status: (run) => <StatusText {...listedStatus(run)} failed={run.state === 'failed'} />,
        stage: (run) => <StagesCell items={listedStages(run)} />,
        time: (run) => <TimeCell work={run} now={now} />,
      }}
      days={tab === 'done' ? { dayOf: finishDay, today: localDay(new Date(now)) } : undefined}
      selectedId={selectedId}
      onSelect={onSelect}
    />
  );
}
