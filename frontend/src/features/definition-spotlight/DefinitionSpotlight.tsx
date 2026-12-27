import { TriangleAlert } from 'lucide-react';
import { judgedDefinitions, spotlight, spotlightMetrics, type Spotlight, type SpotlightMetric } from '@/domain/definitionOutliers';
import { formatTokens } from '@/domain/format';
import { count, formatAverage, type DefinitionUsage } from '@/domain/usageMetrics';
import { DefinitionLink } from '@/features/definition-link/DefinitionLink';
import { Panel, cx } from '@/ui';

const SHOWN = 5;

const WORDS: Record<SpotlightMetric, { question: string; unit: string; format: (value: number) => string }> = {
  errors: { question: 'Fails most often', unit: 'errors per run', format: formatAverage },
  reviewRejections: {
    question: 'Sent back most by Agent review',

    unit: 'times per run',
    format: formatAverage,
  },
  tokens: {
    question: 'Costs most per run',

    unit: 'tokens per run',
    format: formatTokens,
  },
};

function SpotCard({ spot }: { spot: Spotlight }) {
  const { question, unit, format } = WORDS[spot.metric];
  const peak = Math.max(1e-9, ...spot.ranked.map((entry) => entry.perRun));
  return (
    <Panel as="li" padding="sm" aria-label={question} className={cx('space-y-2', spot.leader && 'border-danger')}>
      <h3 className="text-style-overline">{question}</h3>
      {spot.leader ? (
        <div>
          <p className="flex items-center gap-1.5 text-style-title">
            <TriangleAlert aria-hidden className="size-4 shrink-0 text-danger-text" />
            <DefinitionLink name={spot.leader.name} />
          </p>
          <p className="text-style-label">
            <b className="tabular-nums text-heading">{format(spot.leader.perRun)}</b> {unit}
            {spot.times !== null && (
              <>
                , <b className="text-danger-text">{spot.times.toFixed(1)} times</b> the usual {format(spot.usual)}
              </>
            )}{' '}
            over {count(spot.leader.runs, 'run')}
          </p>
        </div>
      ) : (
        <p className="text-style-label">
          No one stands out. The usual is {format(spot.usual)} {unit}.
        </p>
      )}
      <ol className="space-y-1">
        {spot.ranked.slice(0, SHOWN).map((entry) => (
          <li key={entry.name} className="grid grid-cols-[7.5rem_minmax(0,1fr)_3.5rem] items-center gap-2 text-style-caption">
            <span className="truncate" title={entry.name}>
              {entry.name}
            </span>
            <span aria-hidden className="chart-track bar-height-2">
              <span
                className={cx('block h-full', entry === spot.leader ? 'chart-bad' : 'chart-rest')}
                style={{ width: `${String((100 * entry.perRun) / peak)}%` }}
              />
            </span>
            <span className="text-right tabular-nums">{format(entry.perRun)}</span>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

export function DefinitionSpotlight({ definitions }: { definitions: readonly DefinitionUsage[] }) {
  const judged = judgedDefinitions(definitions);
  if (judged.length < 3) return null;
  const spots = spotlightMetrics.map((metric) => spotlight(definitions, metric));
  return (
    <Panel padding="md" className="min-w-0 space-y-3">
      <h2 className="text-style-heading">Which agent or skill needs a look first?</h2>
      <ul className="grid gap-3 lg:grid-cols-3">
        {spots.map((spot) => (
          <SpotCard key={spot.metric} spot={spot} />
        ))}
      </ul>
    </Panel>
  );
}
