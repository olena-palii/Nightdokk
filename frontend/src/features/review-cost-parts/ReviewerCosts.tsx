import type { CostPart, ReviewerCost } from '@/domain/reviewCost';
import { ChartMark } from '@/ui';
import { effortFacts, formatAmount, PART_LOOK, ReviewerIcon, reviewerName, TOKEN_PARTS, tokenFacts } from './reviewers';

function ReviewerRow({ cost, peak, perLine }: { cost: ReviewerCost; peak: number; perLine: boolean }) {
  const unit = perLine ? ' per line' : ' per review';
  const reviews = `${String(cost.reviews)} ${cost.reviews === 1 ? 'review' : 'reviews'}`;
  const name = reviewerName(cost.reviewer);
  return (
    <li className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <ReviewerIcon reviewer={cost.reviewer} />
        <p className="text-style-caption tabular-nums">
          <span className="text-style-label">{name}</span> · {reviews}
        </p>
      </div>
      <div className="flex items-center gap-3">
        <ChartMark
          title={name}
          facts={[
            [['Changed lines', `${cost.lines.toLocaleString('en-US')} in ${reviews}`], ...effortFacts(cost, unit)],
            tokenFacts(cost, unit),
          ]}
          className="chart-stack flex bar-height-6 min-w-1 shrink-0 overflow-hidden"
          style={{ width: `calc((100% - 5rem) * ${String(cost.tokens / peak)})` }}>
          {TOKEN_PARTS.filter((part) => cost[part] > 0).map((part) => (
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

export function ReviewerCosts({
  label,
  costs,
  peak,
  perLine,
}: {
  label: string;
  costs: readonly ReviewerCost[];
  peak: number;
  perLine: boolean;
}) {
  return (
    <ul aria-label={label} className="space-y-3">
      {costs.map((cost) => (
        <ReviewerRow key={cost.reviewer} cost={cost} peak={peak} perLine={perLine} />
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
