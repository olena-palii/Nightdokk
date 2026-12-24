import { changeSizes, sizeVsIssues, type ChangeSize } from '@/domain/reviewReports';
import type { Run } from '@/domain/types';
import { Panel } from '@/ui';
import { TableScroll } from '@/ui';

const WIDTH = 760;
const HEIGHT = 260;
const PAD = { top: 18, bottom: 34, left: 44, right: 52 };
const MID_SHARE = 0.62;

function verdictText(sizes: readonly ChangeSize[]): string {
  const result = sizeVsIssues(sizes);
  if (!result) return 'Too few pull requests to compare sizes.';
  const { medianLines, larger, smaller } = result;
  const fmt = (value: number) => value.toFixed(1);
  if (larger.issuesPerRun === smaller.issuesPerRun)
    return `Size made no difference: ${fmt(larger.issuesPerRun)} issues per run either way.`;
  const more = larger.issuesPerRun > smaller.issuesPerRun ? 'Bigger' : 'Smaller';
  return `${more} changes drew more issues: ${fmt(larger.issuesPerRun)} per run at ${String(medianLines)} lines or more, ${fmt(smaller.issuesPerRun)} below.`;
}

function Axes({
  axisY,
  plotHeight,
  peakAdded,
  peakRemoved,
  peakIssues,
}: Record<'axisY' | 'plotHeight' | 'peakAdded' | 'peakRemoved' | 'peakIssues', number>) {
  return (
    <>
      <line x1={PAD.left} x2={WIDTH - PAD.right} y1={axisY} y2={axisY} stroke="var(--color-border-strong)" />
      <text x={PAD.left - 6} y={PAD.top + 8} textAnchor="end" fontSize="12" fill="var(--color-success-text)">
        +{peakAdded}
      </text>
      <text x={PAD.left - 6} y={axisY + 4} textAnchor="end" fontSize="12" fill="var(--color-text-muted)">
        0
      </text>
      <text x={PAD.left - 6} y={PAD.top + plotHeight} textAnchor="end" fontSize="12" fill="var(--color-danger-text)">
        −{peakRemoved}
      </text>
      <text x={WIDTH - PAD.right + 6} y={PAD.top + 8} fontSize="12" fill="var(--color-accent-text)">
        {peakIssues}
      </text>
      <text x={WIDTH - PAD.right + 6} y={PAD.top + 22} fontSize="12" fill="var(--color-accent-text)">
        issues
      </text>
      <text x={WIDTH - PAD.right + 6} y={PAD.top + plotHeight} fontSize="12" fill="var(--color-accent-text)">
        0
      </text>
    </>
  );
}

export function ChangeSizeChart({ runs }: { runs: readonly Run[] }) {
  const sizes = changeSizes(runs);
  const plotWidth = WIDTH - PAD.left - PAD.right;
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const axisY = PAD.top + plotHeight * MID_SHARE;
  const peakAdded = Math.max(1, ...sizes.map((size) => size.added));
  const peakRemoved = Math.max(1, ...sizes.map((size) => size.removed));
  const linesScale = Math.max(peakAdded / MID_SHARE, peakRemoved / (1 - MID_SHARE)) / plotHeight;
  const peakIssues = Math.max(1, ...sizes.map((size) => size.issues));
  const step = plotWidth / Math.max(1, sizes.length);
  const x = (index: number) => PAD.left + step * (index + 0.5);
  const issueY = (issues: number) => PAD.top + plotHeight - (plotHeight * issues) / peakIssues;
  return (
    <Panel padding="md" className="min-w-0 space-y-3">
      <h2 className="text-style-heading">Do bigger changes get more issues?</h2>
      <p className="text-style-caption">
        {verdictText(sizes)} Each bar is one pull request, oldest on the left: lines added up, lines removed down; the dots are the issues
        logged on it (right axis; no dot means none).
      </p>
      {sizes.length === 0 ? (
        <p className="text-style-caption">No pull requests in the selected projects yet.</p>
      ) : (
        <TableScroll label="Change size chart, scrollable" startAt="end">
          <svg
            viewBox={`0 0 ${String(WIDTH)} ${String(HEIGHT)}`}
            className="mx-auto block max-h-80 w-full min-w-[36rem]"
            role="img"
            aria-label="Lines added and removed and issues logged per pull request">
            <Axes axisY={axisY} plotHeight={plotHeight} peakAdded={peakAdded} peakRemoved={peakRemoved} peakIssues={peakIssues} />
            {sizes.map((size, index) => {
              const barWidth = Math.max(4, step * 0.6);
              const up = size.added / linesScale;
              const down = size.removed / linesScale;
              return (
                <g key={size.runId}>
                  <title>{`${size.runId} · ${size.title}: +${String(size.added)} −${String(size.removed)}, ${String(size.issues)} issues`}</title>
                  <rect
                    x={x(index) - barWidth / 2}
                    y={axisY - up}
                    width={barWidth}
                    height={up}
                    className="fill-fill-success stroke-success"
                  />
                  <rect x={x(index) - barWidth / 2} y={axisY} width={barWidth} height={down} className="fill-fill-danger stroke-danger" />
                  {index % 3 === 0 && (
                    <text x={x(index)} y={HEIGHT - 8} textAnchor="middle" fontSize="12" fill="var(--color-text-muted)">
                      {size.day.slice(5)}
                    </text>
                  )}
                </g>
              );
            })}
            {sizes.map((size, index) =>
              size.issues === 0 ? null : (
                <g key={size.runId}>
                  <circle cx={x(index)} cy={issueY(size.issues)} r={4} className="fill-fill-work stroke-work" />
                  {size.issues > 0 && (
                    <text
                      x={x(index)}
                      y={issueY(size.issues) - 8}
                      textAnchor="middle"
                      fontSize="12"
                      fontWeight="700"
                      paintOrder="stroke"
                      stroke="var(--color-surface)"
                      strokeWidth="4"
                      strokeLinejoin="round"
                      fill="var(--color-accent-text)">
                      {size.issues}
                    </text>
                  )}
                </g>
              ),
            )}
          </svg>
        </TableScroll>
      )}
      <ul className="flex flex-wrap gap-3 text-style-caption">
        <li className="flex items-center gap-1.5">
          <span className="size-3 bar-success" />
          Lines added
        </li>
        <li className="flex items-center gap-1.5">
          <span className="size-3 bar-danger" />
          Lines removed
        </li>
        <li className="flex items-center gap-1.5">
          <span className="size-3 bar-work" />
          Issues logged
        </li>
      </ul>
    </Panel>
  );
}
