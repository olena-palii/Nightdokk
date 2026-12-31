import { formatElapsed, formatSpan, formatTokens } from '@/domain/format';
import {
  finishDay,
  listedSignal,
  listedStages,
  listedStatus,
  localDay,
  secondsSoFar,
  shortId,
  tokensOf,
  type ListedTab,
} from '@/domain/listedRuns';
import type { ListedRun } from '@/domain/orchestratorRuns';
import { RowTitle } from '@/features/row-list/RowTitle';
import { StateIcon } from '@/features/row-parts/StateIcon';
import { StagesCell, StatusText, TimeText } from '@/features/run-list/rowCells';
import { RunTable } from '@/features/run-list/RunTable';
import { useNow } from '@/ui';

function TimeCell({ run, now }: { run: ListedRun; now: number }) {
  const seconds = secondsSoFar(run, now);
  if (seconds === null) return null;
  const tokens = tokensOf(run);
  const time = formatElapsed(seconds);
  return (
    <TimeText
      time={formatSpan(seconds)}
      usage={tokens === 0 ? null : formatTokens(tokens)}
      title={tokens === 0 ? time : `${time}, ${formatTokens(tokens)} tokens`}
    />
  );
}

export interface OrchestratorRunListProps {
  runs: readonly ListedRun[];
  tab: ListedTab;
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
        time: (run) => <TimeCell run={run} now={now} />,
      }}
      days={tab === 'done' ? { dayOf: finishDay, today: localDay(new Date(now)) } : undefined}
      selectedId={selectedId}
      onSelect={onSelect}
    />
  );
}
