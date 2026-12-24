import { ArrowLeftRight, Minus, TrendingDown, TrendingUp } from 'lucide-react';
import { useRef, useState } from 'react';
import { formatRoute } from '@/domain/route';
import { runStartDays } from '@/domain/history';
import { dayBefore } from '@/domain/today';
import { workingRuns } from '@/domain/runCounts';

import { InfoHint, Badge, Button, EmptyState, Panel, Select, cx, focusRing, type SelectOption } from '@/ui';
import { EMPTY_COHORT_FILTER, type CohortFilter } from '@/features/cohort-filter/cohortTypes';
import { CohortComparison } from '@/features/cohort-comparison/CohortComparison';
import { runDiscoveryAnalysis, type DiscoveryFinding } from './cohortMetrics';
import { useRunsStore } from '@/store/runs';
import { useExperimentsStore } from '@/store/experiments';
import { useInsightsStore } from '@/store/insights';
import { useProjectsStore } from '@/store/projects';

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

function confidenceTone(confidence: NonNullable<DiscoveryFinding['confidence']>): 'done' | 'attention' | 'quiet' {
  if (confidence === 'high') return 'done';
  if (confidence === 'medium') return 'attention';
  return 'quiet';
}

function FindingIcon({ kind }: { kind: DiscoveryFinding['kind'] }) {
  if (kind === 'positive') return <TrendingUp size={16} aria-hidden className="mt-0.5 shrink-0 text-success-text" />;
  if (kind === 'regression') return <TrendingDown size={16} aria-hidden className="mt-0.5 shrink-0 text-danger-text" />;
  if (kind === 'cluster') return <ArrowLeftRight size={16} aria-hidden className="mt-0.5 shrink-0 text-attention-text" />;
  return <Minus size={16} aria-hidden className="mt-0.5 shrink-0 text-text-muted" />;
}

function FindingList({
  findings,
  period,
  onCompare,
}: {
  findings: DiscoveryFinding[];
  period: PeriodId;
  onCompare: (pair: { a: CohortFilter; b: CohortFilter }) => void;
}) {
  if (findings.length === 0) {
    return <EmptyState>Not enough varied runs in the {PERIOD_LABELS[period]} to surface clusters.</EmptyState>;
  }
  return (
    <ul className="divide-y divide-divider border rounded-panel border-border">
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
                Compare below
              </Button>
            ) : null}
            {item.confidence === null ? (
              <a className={cx('text-style-label hover:underline', focusRing)} href={formatRoute({ page: 'experiments' })}>
                Open experiments
              </a>
            ) : null}
            {item.confidence ? <Badge tone={confidenceTone(item.confidence)}>{item.confidence} confidence</Badge> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function CompareDiscoverView() {
  const { runs } = useRunsStore();
  const { experiments } = useExperimentsStore();
  const { history, skillInvocations } = useInsightsStore();
  const { isProjectVisible } = useProjectsStore();
  const visibleRuns = workingRuns(runs.filter((run) => isProjectVisible(run.projectId)));
  const compareSection = useRef<HTMLDivElement>(null);

  const [period, setPeriod] = useState<PeriodId>('30d');
  const [filterA, setFilterA] = useState<CohortFilter>({ ...EMPTY_COHORT_FILTER, provider: 'claude' });
  const [filterB, setFilterB] = useState<CohortFilter>({ ...EMPTY_COHORT_FILTER, provider: 'codex' });

  const from = dayBefore(PERIODS[period]);
  const startDay = runStartDays(history);
  const findings = runDiscoveryAnalysis(
    visibleRuns.filter((run) => startDay(run.id) >= from),
    experiments.filter((exp) => exp.startAt.slice(0, 10) >= from),
  );

  const openComparison = (pair: { a: CohortFilter; b: CohortFilter }) => {
    setFilterA(pair.a);
    setFilterB(pair.b);
    compareSection.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="space-y-5">
      <Panel padding="md" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1">
            <h2 className="text-style-heading">What stands out in your runs?</h2>
            <InfoHint label="What this list shows">
              <p>The largest differences between providers, efforts, run types and workflows in the chosen period.</p>
              <p>Each experiment is listed with the outcome its owner recorded.</p>
              <p>Compare below puts a pair on one radar.</p>
            </InfoHint>
          </div>
          <Select aria-label="Discovery period" value={period} options={PERIOD_OPTIONS} onChange={setPeriod} />
        </div>

        <FindingList findings={findings} period={period} onCompare={openComparison} />
      </Panel>

      <div ref={compareSection}>
        <CohortComparison
          runs={visibleRuns}
          skillInvocations={skillInvocations}
          filterA={filterA}
          filterB={filterB}
          onChangeA={setFilterA}
          onChangeB={setFilterB}
        />
      </div>
    </div>
  );
}
