import { TriangleAlert } from 'lucide-react';
import {
  MIN_JUDGED_RUNS,
  OUTLIER_RATIO,
  judgedDefinitions,
  spotlight,
  spotlightMetrics,
  type Spotlight,
  type SpotlightMetric,
} from '@/domain/definitionOutliers';
import { formatTokens } from '@/domain/format';
import { count, formatAverage, type DefinitionUsage } from '@/domain/usageMetrics';
import { DefinitionLink } from '@/features/definition-link/DefinitionLink';
import { InfoHint, Panel, cx } from '@/ui';

const SHOWN = 5;

const WORDS: Record<SpotlightMetric, { question: string; verb: string; unit: string; format: (value: number) => string }> = {
  errors: { question: 'Fails most often', verb: 'fails most often', unit: 'errors per run', format: formatAverage },
  reviewRejections: {
    question: 'Sent back most by Agent review',
    verb: 'is sent back most by Agent review',
    unit: 'times per run',
    format: formatAverage,
  },
  tokens: {
    question: 'Costs most per run',
    verb: 'costs most per run',
    unit: 'tokens per run',
    format: formatTokens,
  },
};

function headline(spots: readonly Spotlight[]): string {
  const found = spots.flatMap((spot) => (spot.leader ? [`${spot.leader.name} ${WORDS[spot.metric].verb}`] : []));
  if (found.length === 0) return 'Nothing stands out: no agent or skill is far from the others on errors, returns or cost.';
  const last = found.at(-1) ?? '';
  return `${found.length > 1 ? `${found.slice(0, -1).join(', ')} and ${last}` : last}.`;
}

function SpotCard({ spot }: { spot: Spotlight }) {
  const { question, unit, format } = WORDS[spot.metric];
  const peak = Math.max(1e-9, ...spot.ranked.map((entry) => entry.perRun));
  return (
    <li
      aria-label={question}
      className={cx('space-y-2 border rounded-panel bg-surface-elevated p-panel-sm', spot.leader ? 'border-danger' : 'border-border')}>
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
    </li>
  );
}

export function DefinitionSpotlight({ definitions }: { definitions: readonly DefinitionUsage[] }) {
  const judged = judgedDefinitions(definitions);
  if (judged.length < 3) return null;
  const spots = spotlightMetrics.map((metric) => spotlight(definitions, metric));
  const leftOut = definitions.length - judged.length;
  return (
    <Panel padding="md" className="min-w-0 space-y-3">
      <div className="flex items-center gap-1">
        <h2 className="text-style-heading">Which agent or skill needs a look first?</h2>
        <InfoHint label="How a name gets flagged">
          <p>
            A name is flagged when its rate is at least {OUTLIER_RATIO} times the usual one. The usual one is the middle value across the{' '}
            {judged.length} agents and skills with {MIN_JUDGED_RUNS} runs or more.
          </p>
          {leftOut > 0 && (
            <p>
              {leftOut} with fewer runs {leftOut === 1 ? 'is' : 'are'} left out.
            </p>
          )}
          <p>Open a name to read its file and its versions.</p>
        </InfoHint>
      </div>
      <p className="text-style-body">
        <b>{headline(spots)}</b>
      </p>
      <ul className="grid gap-3 lg:grid-cols-3">
        {spots.map((spot) => (
          <SpotCard key={spot.metric} spot={spot} />
        ))}
      </ul>
    </Panel>
  );
}
