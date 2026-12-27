import { ArrowLeftRight, TrendingDown, TrendingUp } from 'lucide-react';
import { useState } from 'react';
import { runStartDays } from '@/domain/history';
import { dayBefore } from '@/domain/today';
import type { Run } from '@/domain/types';

import { Badge, Button, EmptyState, Panel, Select, type SelectOption } from '@/ui';
import type { CohortPair } from '@/features/cohort-filter/cohortTypes';
import { runDiscoveryAnalysis, type DiscoveryFinding } from './cohortMetrics';
import { useExperimentJudge } from '@/features/experiment-verdict/useExperimentVerdict';
import { useExperimentsStore } from '@/store/experiments';
import { useInsightsStore } from '@/store/insights';

const PERIODS = { '7d': 7, '30d': 30, '3m': 90, '1y': 365 } as const;
type PeriodId = keyof typeof PERIODS;
const PERIOD_LABELS: Record<PeriodId, string> = {
  '7d': 'last 7 days',
  '30d': 'last 30 days',
  '3m': 'last 3 months',
  '1y': 'last year',
};
const PERIOD_OPTIONS: SelectOption<PeriodId>[] = [
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: '3m', label: 'Last 3 months' },
  { value: '1y', label: 'Last 1 year' },
];

function confidenceTone(confidence: DiscoveryFinding['confidence']): 'done' | 'attention' | 'quiet' {
  if (confidence === 'high') return 'done';
  if (confidence === 'medium') return 'attention';
  return 'quiet';
}

function FindingIcon({ kind }: { kind: DiscoveryFinding['kind'] }) {
  if (kind === 'positive') return <TrendingUp size={16} aria-hidden className="mt-0.5 shrink-0 text-success-text" />;
  if (kind === 'regression') return <TrendingDown size={16} aria-hidden className="mt-0.5 shrink-0 text-danger-text" />;
  return <ArrowLeftRight size={16} aria-hidden className="mt-0.5 shrink-0 text-attention-text" />;
}

function FindingList({
  findings,
  period,
  onCompare,
}: {
  findings: DiscoveryFinding[];
  period: PeriodId;
  onCompare: (pair: CohortPair) => void;
}) {
  if (findings.length === 0) {
    return <EmptyState>Not enough varied runs in the {PERIOD_LABELS[period]} to surface clusters.</EmptyState>;
  }
  return (
    <Panel as="ul" className="divide-y divide-divider bg-transparent">
      {findings.map((item) => (
        <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 px-3 py-2.5">
          <div className="flex min-w-0 flex-[1_1_16rem] items-start gap-2.5">
            <FindingIcon kind={item.kind} />
            <div className="space-y-0.5">
              <div className="text-style-label text-heading">{item.title}</div>
              <p className="text-style-caption text-text-secondary">{item.detail}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {item.compare ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  if (item.compare) onCompare(item.compare);
                }}>
                Compare
              </Button>
            ) : null}
            <Badge tone={confidenceTone(item.confidence)} mark={false}>
              {item.confidence} confidence
            </Badge>
          </div>
        </li>
      ))}
    </Panel>
  );
}

export interface RunFindingsProps {
  runs: readonly Run[];
  onCompare: (pair: CohortPair) => void;
}

export function RunFindings({ runs, onCompare }: RunFindingsProps) {
  const { experiments } = useExperimentsStore();
  const { history } = useInsightsStore();
  const judge = useExperimentJudge();
  const [period, setPeriod] = useState<PeriodId>('30d');

  const from = dayBefore(PERIODS[period]);
  const startDay = runStartDays(history);
  const findings = runDiscoveryAnalysis(
    runs.filter((run) => startDay(run.id) >= from),
    experiments
      .filter((exp) => exp.startAt.slice(0, 10) >= from)
      .map((exp) => {
        const { sampleBefore, sampleAfter } = judge(exp).impact;
        return { exp, runsBefore: sampleBefore, runsAfter: sampleAfter };
      }),
  );

  return (
    <Panel padding="md" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-style-heading">What stands out in your runs?</h2>
        <Select aria-label="Discovery period" value={period} options={PERIOD_OPTIONS} onChange={setPeriod} />
      </div>

      <FindingList findings={findings} period={period} onCompare={onCompare} />
    </Panel>
  );
}
