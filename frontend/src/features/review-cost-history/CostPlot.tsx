import { changeSizeOf } from '@/domain/changeSizes';
import type { CostBar } from '@/domain/reviewCost';
import { AreaLabels } from '@/features/area-labels/AreaLabels';
import { HistoryPlot, type HistoryLook } from '@/features/history-plot/HistoryPlot';
import { LineCounts } from '@/features/pull-request-link/LineChanges';
import { formatAmount, PART_LOOK, ReviewerIcon } from '@/features/review-cost-parts/reviewers';
import { Badge } from '@/ui';

export type BarFacts = HistoryLook<CostBar>['factsOf'];

function changeOf({ areas, added, removed, files }: CostBar) {
  const changed = `${String(files)} ${files === 1 ? 'file' : 'files'}`;
  const label = changeSizeOf(added + removed).toUpperCase();
  const size = `PR size ${label}, ${String(added)} lines added, ${String(removed)} removed in ${changed}`;
  return {
    text: areas.length > 0 ? `Areas ${areas.join(' ')}, ${size}` : size,
    content: (
      <div className="space-y-1">
        {areas.length > 0 && (
          <div className="flex items-start justify-between gap-4">
            Areas
            <span className="flex flex-wrap justify-end gap-1">
              <AreaLabels areas={areas} />
            </span>
          </div>
        )}
        <p className="flex items-center justify-between gap-4 whitespace-nowrap">
          PR size
          <span className="flex items-center gap-1.5">
            <span>
              <LineCounts added={added} removed={removed} /> · {changed}
            </span>
            <Badge>{label}</Badge>
          </span>
        </p>
      </div>
    ),
  };
}

const COST_LOOK: Omit<HistoryLook<CostBar>, 'factsOf'> = {
  format: formatAmount,
  headerOf: changeOf,
  fillOf: (bar) =>
    bar.parts
      .filter(({ value }) => value > 0)
      .map(({ part, value }) => (
        <span key={part} className={`w-full ${PART_LOOK[part].className}`} style={{ height: `${String((100 * value) / bar.value)}%` }} />
      )),
  footOf: (bar) => (
    <span className="flex justify-center gap-1 pt-1 pb-2">
      {bar.reviewers.map((reviewer) => (
        <ReviewerIcon key={reviewer} reviewer={reviewer} />
      ))}
    </span>
  ),
};

interface CostPlotProps {
  title: string;
  bars: readonly CostBar[];
  ticks: readonly number[];
  unit: string;
  factsOf: BarFacts;
}

export function CostPlot({ factsOf, ...plot }: CostPlotProps) {
  return <HistoryPlot {...plot} look={{ ...COST_LOOK, factsOf }} />;
}
