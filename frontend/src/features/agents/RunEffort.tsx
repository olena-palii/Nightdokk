import { askCount, budgetUsage, formatElapsed, formatTokens, formatUsd, runTotals } from '@/domain/format';
import type { Run } from '@/domain/types';
import { usageTone } from '@/domain/runLoad';
import { Meter } from '@/ui';
import { RunLoad } from '@/features/run-load/RunLoad';
import { RunTimeline } from '@/features/run-timeline/RunTimeline';
import { Fact } from './Fact';

function times(count: number): string {
  return count === 1 ? '1 time' : `${String(count)} times`;
}

export function RunEffort({ run }: { run: Run }) {
  return (
    <div className="space-y-5">
      <EffortMetrics run={run} />
      <RunLoad run={run} />
      <RunTimeline run={run} />
    </div>
  );
}

function EffortMetrics({ run }: { run: Run }) {
  const { tokens, costUsd, costComplete } = runTotals(run);
  const budget = budgetUsage(run);
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
      <Fact label="Elapsed">{formatElapsed(run.elapsedSec)}</Fact>
      <Fact label="Asked you">{times(askCount(run))}</Fact>
      <Fact label="Tokens">{formatTokens(tokens)}</Fact>
      <Fact label="Sent back">{times(run.loops.length)}</Fact>
      <Fact label="Cost">{costComplete ? formatUsd(costUsd) : <span className="text-style-caption">Not reported, tokens only</span>}</Fact>
      <Fact label="Limit">
        {budget ? (
          <>
            {budget.used} <span className="text-style-caption">of {budget.max}</span>
            <Meter className="mt-1" value={budget.pct} label="Budget usage" tone={usageTone(budget.pct)} />
          </>
        ) : (
          <span className="text-style-caption">No limit</span>
        )}
      </Fact>
    </dl>
  );
}
