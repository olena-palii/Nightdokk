import { askCount, formatElapsed, formatTokens, formatUsd, limitUsage, runTotals } from '@/domain/format';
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
      <LimitsOfRun run={run} />
      <RunLoad run={run} />
      <RunTimeline run={run} />
    </div>
  );
}

function EffortMetrics({ run }: { run: Run }) {
  const { tokens, costUsd, costComplete } = runTotals(run);
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
      <Fact label="Elapsed">{formatElapsed(run.elapsedSec)}</Fact>
      <Fact label="Asked you">{times(askCount(run))}</Fact>
      <Fact label="Tokens">{formatTokens(tokens)}</Fact>
      <Fact label="Sent back">{times(run.loops.length)}</Fact>
      <Fact label="Cost">{costComplete ? formatUsd(costUsd) : <span className="text-style-caption">Not reported, tokens only</span>}</Fact>
    </dl>
  );
}

function LimitsOfRun({ run }: { run: Run }) {
  const usage = limitUsage(run);
  if (usage.length === 0) return null;
  const round = Math.min(run.loops.length + 1, run.maxRounds);
  const rounds = { name: 'Rounds', used: String(round), max: String(run.maxRounds), pct: Math.round((round / run.maxRounds) * 100) };
  return (
    <section aria-label="Limits of this run" className="space-y-2">
      <h3 className="text-style-subheading">Limits of this run</h3>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
        {(run.kind === 'job' ? usage : [rounds, ...usage]).map((limit) => (
          <Fact key={limit.name} label={limit.name}>
            {limit.used} <span className="text-style-caption">of {limit.max}</span>
            <Meter className="mt-1" value={limit.pct} label={`${limit.name} used`} tone={usageTone(limit.pct)} />
          </Fact>
        ))}
      </dl>
    </section>
  );
}
