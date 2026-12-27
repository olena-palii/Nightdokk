import { gateRoad, type GateRoad as Road, type GateStop, type ReturnGate } from '@/domain/efficiency';
import { PERIOD_DAYS } from '@/domain/pullRequestInsights';
import { recentRuns } from '@/domain/runDays';
import type { PullRequestCondition, Run } from '@/domain/types';
import { count } from '@/domain/usageMetrics';
import { PERIOD_WORDS } from '@/features/period-switch/periodWords';
import { PeriodHeading, type PeriodProps } from '@/features/period-switch/PeriodHeading';
import { Panel, SegmentedMeter, type MeterSegment } from '@/ui';

const GATE_NAMES: Record<ReturnGate, string> = { checks: 'Checks', agent_review: 'Agent review', review: 'Your review' };
const CONDITIONS: readonly { id: PullRequestCondition; label: string; tone: MeterSegment['tone']; swatch: string }[] = [
  { id: 'ci', label: 'CI', tone: 'accent', swatch: 'bar-work' },
  { id: 'conflict', label: 'Merge conflicts', tone: 'review', swatch: 'bar-review' },
  { id: 'comments', label: 'Comments', tone: 'warn', swatch: 'bar-attention' },
];

function Station({ stop, road: { returns, checks } }: { stop: GateStop; road: Road }) {
  const name = GATE_NAMES[stop.gate];
  const share = Math.round(100 * (stop.share ?? 0));
  const segments: MeterSegment[] =
    stop.gate === 'checks'
      ? CONDITIONS.map(({ id, label, tone }) => ({ id, label, tone, count: checks[id] }))
      : [{ id: stop.gate, label: name, tone: 'accent', count: stop.times }];
  return (
    <Panel as="li" padding="sm" aria-label={name} className="min-w-0 flex-1 space-y-2">
      <h3 className="text-style-subheading">{name}</h3>
      <p className="tabular-nums text-heading">
        <b className="text-style-title">{stop.share === null ? '—' : `${String(share)}%`}</b>{' '}
        <span className="text-style-caption">of all returns</span>
      </p>
      <SegmentedMeter
        segments={segments}
        total={returns}
        valueNow={share}
        label={`${name}, share of all returns`}
        remainderLabel="Other gates"
      />
      <p className="text-style-caption tabular-nums">
        {stop.times} of {count(returns, 'return')}
      </p>
      {stop.gate === 'checks' && (
        <ul aria-label="Checks parts" className="flex flex-wrap gap-x-3 gap-y-1 text-style-caption">
          {CONDITIONS.map(({ id, label, swatch }) => (
            <li key={id} className="flex items-center gap-1.5">
              <span aria-hidden className={`chart-swatch ${swatch}`} />
              {label}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function GateRoad({ runs, period, onPeriodChange }: PeriodProps & { runs: readonly Run[] }) {
  const road = gateRoad(recentRuns(runs, PERIOD_DAYS[period]));
  const { now } = PERIOD_WORDS[period];
  return (
    <Panel padding="md" className="space-y-3">
      <PeriodHeading title="Are problems caught before they reach you?" period={period} onPeriodChange={onPeriodChange} />
      <p className="text-style-caption">
        {road.returns === 0
          ? `No returns to Work ${now}`
          : `${String(road.beforeYou)} of ${count(road.returns, 'return')} ${now} happened before your review`}
      </p>
      <ol className="flex flex-col gap-2 md:flex-row md:items-stretch">
        <Panel as="li" className="grid place-items-center border-dashed px-4 py-2 text-style-label bg-transparent">
          Work
        </Panel>
        {road.gates.map((stop) => (
          <Station key={stop.gate} stop={stop} road={road} />
        ))}
        <Panel as="li" className="grid place-items-center border-dashed px-4 py-2 text-style-label bg-transparent">
          Merged
        </Panel>
      </ol>
    </Panel>
  );
}
