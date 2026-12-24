import { cellsOf, latestShifts, MAX_CELLS, type ShiftEntry } from '@/domain/shiftLog';
import { STAGE_BOX_LABELS, type StageBoxState } from '@/ui';

export interface ShiftRun extends ShiftEntry {
  state: StageBoxState;
}

const COLUMN = 10;
const CELL = 4;
const LIMIT = 48;

export function ShiftLog({ runs }: { runs: readonly ShiftRun[] }) {
  const shown = latestShifts(runs, LIMIT);
  if (shown.length === 0) return null;
  const width = shown.length * COLUMN;
  const height = MAX_CELLS * CELL;
  return (
    <svg
      className="shift-log"
      width={width}
      height={height}
      viewBox={`0 0 ${String(width)} ${String(height)}`}
      role="img"
      aria-label={`The latest ${String(shown.length)} runs, height is working time`}>
      {shown.map(({ id, title, minutes, state }, index) => (
        <path
          key={id}
          data-phase={state}
          d={Array.from(
            { length: cellsOf(minutes) },
            (_, cell) => `M${String(index * COLUMN)} ${String(height - (cell + 1) * CELL + 1)}h8v3h-8z`,
          ).join('')}>
          <title>{`${title} · ${String(Math.round(minutes))} min · ${STAGE_BOX_LABELS[state]}`}</title>
        </path>
      ))}
    </svg>
  );
}
