import { inkOf } from '@/styles/theme';
import { COMPARISON_AXIS_IDS, type AxisShare, type ComparisonAxisId } from '@/domain/groupComparison';

export const AXIS_WORDS: Record<ComparisonAxisId, string> = {
  checks: 'Checks',
  agent_review: 'Agent review',
  owner: 'Your review',
  no_ask: 'No asks',
  budget: 'Budget',
};

export interface RadarSeries {
  key: string;
  colour: string;
  shares: readonly AxisShare[];
  dashed?: boolean;
}

const SIZE = 240;
const CENTER = SIZE / 2;
const RADIUS = 72;
const MARGIN = 22;
const HEIGHT = 222;

function point(index: number, scale: number) {
  const angle = (2 * Math.PI * index) / COMPARISON_AXIS_IDS.length;
  return { x: CENTER + RADIUS * scale * Math.sin(angle), y: CENTER - RADIUS * scale * Math.cos(angle) };
}

const polygon = (scales: readonly number[]) =>
  scales
    .map((scale, index) => {
      const { x, y } = point(index, scale);
      return `${String(x)},${String(y)}`;
    })
    .join(' ');

const percent = (share: number | null) => (share === null ? '—' : String(Math.round(share * 100)));

export function ScoreRadar({ series, label }: { series: readonly RadarSeries[]; label: string }) {
  const single = series.length === 1 ? series[0] : undefined;
  return (
    <svg
      viewBox={`${String(-MARGIN)} 0 ${String(SIZE + 2 * MARGIN)} ${String(HEIGHT)}`}
      role="img"
      aria-label={label}
      className="mx-auto block w-full max-w-64">
      {[0.5, 1].map((scale) => (
        <polygon key={scale} points={polygon(COMPARISON_AXIS_IDS.map(() => scale))} fill="none" stroke="var(--color-border-strong)" />
      ))}
      {COMPARISON_AXIS_IDS.map((axis, index) => {
        const edge = point(index, 1);
        const at = point(index, 1.42);
        const share = single?.shares[index]?.share ?? null;
        return (
          <g key={axis}>
            <line x1={CENTER} y1={CENTER} x2={edge.x} y2={edge.y} stroke="var(--color-border)" />
            <text x={at.x} y={at.y - 3} textAnchor="middle" fontSize="13" fill="var(--color-text-secondary)">
              {AXIS_WORDS[axis]}
            </text>
            {single && (
              <text x={at.x} y={at.y + 12} textAnchor="middle" fontSize="14" fontWeight="700" fill={inkOf(single.colour)}>
                {percent(share)}
              </text>
            )}
          </g>
        );
      })}
      {series.map(({ key, colour, shares, dashed }) => (
        <g key={key} fill={colour}>
          <polygon
            points={polygon(shares.map(({ share }) => share ?? 0))}
            stroke={colour}
            strokeWidth="2"
            strokeDasharray={dashed ? '5 3' : undefined}
            fillOpacity={series.length > 1 ? 0.12 : 0.22}
          />
          {shares.map(({ axis, share }, index) => {
            const { x, y } = point(index, share ?? 0);
            return <circle key={axis} cx={x} cy={y} r={3} stroke="var(--color-surface)" />;
          })}
        </g>
      ))}
    </svg>
  );
}
