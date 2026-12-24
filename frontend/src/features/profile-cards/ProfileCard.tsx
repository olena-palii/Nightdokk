import { Crown } from 'lucide-react';
import type { RunEnds, ScoreCard } from '@/domain/scoreCards';
import { MIN_COMPARED_RUNS } from '@/domain/groupComparison';
import { count } from '@/domain/usageMetrics';
import { cx, type CrewMember } from '@/ui';
import { ScoreRadar } from '@/features/score-comparison/ScoreRadar';
import { Coordinators } from './Coordinators';

const ENDS: readonly { key: keyof RunEnds; label: string; colour: string }[] = [
  { key: 'firstRound', label: 'first round', colour: 'chart-good' },
  { key: 'sentBack', label: 'sent back, then done', colour: 'chart-warn' },
  { key: 'failed', label: 'failed', colour: 'chart-bad' },
];

function EndsBar({ ends, profile }: { ends: RunEnds; profile: string }) {
  const total = ends.firstRound + ends.sentBack + ends.failed;
  const words = ENDS.map(({ key, label }) => `${String(ends[key])} ${label}`).join(', ');
  return (
    <div className="space-y-1">
      <div className="text-style-overline">How its runs ended</div>
      <div role="img" aria-label={`${profile}: ${words}`} className="chart-stack flex bar-height-5 overflow-hidden">
        {ENDS.filter(({ key }) => ends[key] > 0).map(({ key, colour }) => (
          <div
            key={key}
            className={cx('grid place-items-center', colour)}
            style={{ width: `${String((100 * ends[key]) / Math.max(1, total))}%` }}>
            <span className="bar-figure">{ends[key]}</span>
          </div>
        ))}
      </div>
      <p className="text-style-caption">{words}</p>
    </div>
  );
}

function Trend({ trend }: { trend: number | null }) {
  if (trend === null) return <span className="block text-style-caption">no score a week ago</span>;
  if (trend === 0) return <span className="block text-style-caption">= same as a week ago</span>;
  return (
    <span className={cx('block text-style-caption font-bold', trend > 0 ? 'text-success-text' : 'text-danger-text')}>
      {trend > 0 ? '▲ +' : '▼ −'}
      {Math.abs(trend)} since a week ago
    </span>
  );
}

export function ProfileCard({
  card,
  colour,
  coordinators,
  comparing,
  onCompare,
}: {
  card: ScoreCard<string>;
  colour: string;
  coordinators: readonly CrewMember[];
  comparing: boolean;
  onCompare: (profile: string) => void;
}) {
  if (card.kind === 'too_few') {
    return (
      <article aria-label={card.group} className="space-y-2 border rounded-panel border-border bg-surface-elevated p-panel text-center">
        <Coordinators names={coordinators} dim />
        <h3 className="text-style-heading">{card.group}</h3>
        <p className="text-style-caption">{card.model}</p>
        <p className="text-style-label">
          {count(card.finished, 'finished run')}: needs {MIN_COMPARED_RUNS} to get a score
        </p>
      </article>
    );
  }
  return (
    <article
      aria-label={`${card.group}, rank ${String(card.rank)}`}
      className="space-y-1.5 border rounded-panel border-border bg-surface-elevated p-panel-sm"
      style={{ borderTop: `var(--token-line-width-metric) solid ${colour}` }}>
      <div className="flex items-center gap-2">
        <span className="inline-flex items-center gap-1 bg-surface-subtle px-2 rounded-badge py-0.5 text-style-label font-bold text-heading">
          {card.rank === 1 && <Crown aria-hidden className="size-3.5 shrink-0" />}
          {card.tiedRank ? '=' : '#'}
          {card.rank}
        </span>
        <button
          type="button"
          aria-pressed={comparing}
          onClick={() => onCompare(card.group)}
          className={cx(
            'cursor-pointer border rounded-control px-2 py-0.5 text-style-caption',
            comparing ? 'border-current font-bold' : 'border-border text-text-muted hover:text-text',
          )}>
          {comparing ? 'Comparing' : 'Compare'}
        </button>
        <p className="ml-auto shrink-0 tabular-nums text-heading">
          <b className="text-style-title">{card.score}</b>
          <span className="text-style-caption"> / 100</span>
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Coordinators names={coordinators} />
        <div className="min-w-0 flex-1">
          <h3 className="wrap-anywhere text-style-heading" title={card.group}>
            {card.group}
          </h3>
          <p className="text-style-caption">
            {card.model} · {count(card.finished, 'finished run')}
          </p>
          <Trend trend={card.trend} />
        </div>
      </div>
      <ScoreRadar series={[{ key: card.group, colour, shares: card.comparison.shares }]} label={`${card.group}'s shares, in percent`} />
      <EndsBar ends={card.ends} profile={card.group} />
    </article>
  );
}
