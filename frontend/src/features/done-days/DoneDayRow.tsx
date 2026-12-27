import { formatElapsed, formatTokens, formatUsd, runTotals } from '@/domain/format';
import { dayLabel, runDay } from '@/domain/runDays';
import type { Run } from '@/domain/types';

function daySummary(runs: readonly Run[]): string[] {
  const merged = runs.filter((run) => run.pr?.state === 'merged').length;
  const cancelled = runs.filter((run) => run.status.state === 'cancelled').length;
  const gated = runs.filter((run) => run.workflow !== null);
  const firstTry = gated.filter((run) => run.status.state === 'completed' && run.loops.length === 0).length;
  const totals = runs.map(runTotals);
  const usd = totals.reduce((sum, total) => sum + total.costUsd, 0);
  const tokens = totals.filter((total) => !total.costComplete).reduce((sum, total) => sum + total.tokens, 0);
  return [
    gated.length > 0 || merged > 0 ? `${String(merged)} merged` : '',
    cancelled > 0 ? `${String(cancelled)} cancelled` : '',
    gated.length > 0 ? `${String(firstTry)} of ${String(gated.length)} passed the gates in one round` : '',
    usd > 0 ? formatUsd(usd) : '',
    tokens > 0 ? `${formatTokens(tokens)} tokens` : '',
    formatElapsed(runs.reduce((sum, run) => sum + run.elapsedSec, 0)),
  ].filter(Boolean);
}

export function DoneDayRow({ runs, index, columns }: { runs: readonly Run[]; index: number; columns: number }) {
  const run = runs[index];
  const previous = runs[index - 1];
  if (!run) return null;
  const day = runDay(run);
  if (previous && runDay(previous) === day) return null;
  const sameDay = runs.filter((item) => runDay(item) === day);
  return (
    <tr className="run-day">
      <th scope="rowgroup" colSpan={columns}>
        <div>
          <strong>{dayLabel(day)}</strong>
          <span>{daySummary(sameDay).join(' · ')}</span>
        </div>
      </th>
    </tr>
  );
}
