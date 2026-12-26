import type { CostPart, ReviewerCost } from '@/domain/reviewCost';
import { ChartMark } from '@/ui';
import { formatAmount, formatSeconds, PART_LOOK, ReviewerIcon, reviewerName, TOKEN_PARTS } from './reviewers';

function ReviewerRow({ cost, peak }: { cost: ReviewerCost; peak: number }) {
  const name = reviewerName(cost.reviewer);
  return (
    <li className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <ReviewerIcon reviewer={cost.reviewer} />
        <p className="text-style-caption tabular-nums">
          <span className="text-style-label">{name}</span> · {cost.reviews} {cost.reviews === 1 ? 'review' : 'reviews'}
        </p>
      </div>
      <div className="flex items-center gap-3">
        <ChartMark
          title={name}
          facts={[
            ...TOKEN_PARTS.map((part) => [PART_LOOK[part].label, formatAmount(cost[part])] as const),
            ['Together', formatAmount(cost.tokens)],
            ['Average steps', String(Math.round(cost.steps))],
            ['Average time', formatSeconds(cost.seconds)],
          ]}
          className="chart-stack flex bar-height-6 min-w-1 shrink-0 overflow-hidden"
          style={{ width: `calc((100% - 5rem) * ${String(cost.tokens / peak)})` }}>
          {TOKEN_PARTS.map((part) => (
            <span key={part} className={`h-full ${PART_LOOK[part].className}`} style={{ flexGrow: cost[part] }} />
          ))}
        </ChartMark>
        <b className="tabular-nums text-style-title whitespace-nowrap text-heading">
          <span className="column-figure bar-total">{formatAmount(cost.tokens)}</span>
        </b>
      </div>
    </li>
  );
}

export function ReviewerCosts({ label, costs, peak }: { label: string; costs: readonly ReviewerCost[]; peak: number }) {
  return (
    <ul aria-label={label} className="space-y-3">
      {costs.map((cost) => (
        <ReviewerRow key={cost.reviewer} cost={cost} peak={peak} />
      ))}
    </ul>
  );
}

export function PartLegend({ label, parts }: { label: string; parts: readonly CostPart[] }) {
  return (
    <ul aria-label={label} className="flex flex-wrap gap-3 text-style-caption">
      {parts.map((part) => (
        <li key={part} className="flex items-center gap-1.5">
          <span className={`chart-swatch ${PART_LOOK[part].className}`} />
          {PART_LOOK[part].label}
        </li>
      ))}
    </ul>
  );
}

export const TokenLegend = () => <PartLegend label="Token types" parts={TOKEN_PARTS} />;
