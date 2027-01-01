import { formatElapsed, formatSpan, formatTokens } from '@/domain/format';
import { secondsSoFar, tokensOf } from '@/domain/listedRuns';
import type { ListedRun } from '@/domain/orchestratorRuns';
import { TimeText } from '@/features/run-list/rowCells';

export interface TimeCellProps {
  work: Pick<ListedRun, 'started_at' | 'finished_at'> & { usage: ListedRun['usage'] | null };
  now: number;
}

export function TimeCell({ work, now }: TimeCellProps) {
  const seconds = secondsSoFar(work, now);
  if (seconds === null) return null;
  const tokens = work.usage ? tokensOf({ usage: work.usage }) : 0;
  const time = formatElapsed(seconds);
  return (
    <TimeText
      time={formatSpan(seconds)}
      usage={tokens === 0 ? null : formatTokens(tokens)}
      title={tokens === 0 ? time : `${time}, ${formatTokens(tokens)} tokens`}
    />
  );
}
