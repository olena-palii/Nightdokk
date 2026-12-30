import { inkOf } from '@/styles/theme';
import { useEffect, useRef, type ReactNode } from 'react';
import type { ScoredCard } from '@/domain/scoreCards';
import { COMPARISON_AXES, COMPARISON_AXIS_IDS } from '@/domain/groupComparison';
import { Button, Panel, useMediaQuery } from '@/ui';
import { ScoreRules } from './ScoreRules';
import { ScoreRadar } from './ScoreRadar';

type Side = Pick<ScoredCard<string>, 'group' | 'comparison' | 'score'> & { colour: string; name?: ReactNode };

function tally(a: Side, b: Side): string {
  const wins = (x: Side, y: Side) =>
    x.comparison.shares.filter((share, index) => (share.share ?? -1) > (y.comparison.shares[index]?.share ?? -1)).length;
  const [left, right] = [wins(a, b), wins(b, a)];
  if (left === right) return `Even: each is ahead on ${String(left)} of ${String(COMPARISON_AXIS_IDS.length)} axes.`;
  const [leader, axes] = left > right ? [a.group, left] : [b.group, right];
  return `${leader} is ahead on ${String(axes)} of ${String(COMPARISON_AXIS_IDS.length)} axes.`;
}

export function HeadToHead({ a, b, onClose }: { a: Side; b: Side; onClose?: () => void }) {
  const panel = useRef<HTMLElement>(null);
  const shownPair = useRef('');
  const still = useMediaQuery('(prefers-reduced-motion: reduce)');
  useEffect(() => {
    const pair = `${a.group}\n${b.group}`;
    if (!onClose || shownPair.current === pair) return;
    shownPair.current = pair;
    panel.current?.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' });
  }, [a.group, b.group, onClose, still]);
  const series = [
    { key: a.group, colour: a.colour, shares: a.comparison.shares },
    { key: b.group, colour: b.colour, shares: b.comparison.shares, dashed: true },
  ];
  return (
    <Panel
      as="section"
      padding="md"
      ref={panel}
      aria-label={`${a.group} against ${b.group}`}
      className="grid gap-4 bg-surface-muted md:grid-cols-[16rem_1fr]">
      <ScoreRadar series={series} label={`${a.group} and ${b.group} on one radar; ${b.group} is dashed`} />
      <div className="min-w-0 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-style-heading">
            <span style={{ color: inkOf(a.colour) }}>
              {a.name ?? a.group} {a.score}
            </span>{' '}
            against{' '}
            <span style={{ color: inkOf(b.colour) }}>
              {b.name ?? b.group} {b.score}
            </span>{' '}
            <span className="text-style-caption">(dashed)</span>
          </h3>
          <span className="mr-auto">
            <ScoreRules />
          </span>
          {onClose ? (
            <Button size="sm" variant="secondary" onClick={onClose}>
              Close
            </Button>
          ) : null}
        </div>
        <p className="text-style-label">{tally(a, b)}</p>
        <table className="w-full text-style-label">
          <thead>
            <tr className="border-b border-divider text-style-caption">
              <th scope="col" className="text-left font-normal">
                Share of finished runs
              </th>
              <th scope="col" className="pl-3 text-right" style={{ color: inkOf(a.colour) }}>
                {a.group}
              </th>
              <th scope="col" className="pl-3 text-right" style={{ color: inkOf(b.colour) }}>
                {b.group}
              </th>
              <th scope="col" className="pl-3 text-right font-normal">
                Ahead
              </th>
            </tr>
          </thead>
          <tbody>
            {COMPARISON_AXIS_IDS.map((axis, index) => {
              const left = a.comparison.shares[index]?.share ?? null;
              const right = b.comparison.shares[index]?.share ?? null;
              const winner = left === null || right === null || left === right ? 'Even' : left > right ? a.group : b.group;
              const pct = (share: number | null) => (share === null ? '—' : `${String(Math.round(share * 100))}%`);
              return (
                <tr key={axis} className="border-b border-divider">
                  <th scope="row" className="py-1 text-left font-normal">
                    {COMPARISON_AXES[axis].label}
                  </th>
                  <td className="pl-3 text-right tabular-nums">{pct(left)}</td>
                  <td className="pl-3 text-right tabular-nums">{pct(right)}</td>
                  <td className="pl-3 text-right font-bold">{winner}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
