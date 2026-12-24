import { dailyEnds } from '@/domain/efficiency';
import { AxisLabels } from '@/features/axis-labels/AxisLabels';
import type { Run } from '@/domain/types';
import { Panel, cx } from '@/ui';

const DAYS = 14;
const PARTS = [
  { key: 'firstRound', label: 'First try', colour: 'bar-success' },
  { key: 'sentBack', label: 'Sent back, then done', colour: 'bar-attention' },
  { key: 'failed', label: 'Failed', colour: 'bar-danger' },
] as const;

const shortDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function share(days: ReturnType<typeof dailyEnds>) {
  const firstRound = days.reduce((sum, day) => sum + day.firstRound, 0);
  const all = days.reduce((sum, day) => sum + day.firstRound + day.sentBack + day.failed, 0);
  return all > 0 ? Math.round((100 * firstRound) / all) : null;
}

export function RunPath({ runs }: { runs: readonly Run[] }) {
  const days = dailyEnds(runs, DAYS);
  const peak = Math.max(1, ...days.map((day) => day.firstRound + day.sentBack + day.failed));
  const [earlier, later] = [share(days.slice(0, 7)), share(days.slice(7))];
  const direction =
    earlier === null || later === null
      ? 'Too few finished runs to see a direction.'
      : later === earlier
        ? `First-try share held at ${String(later)}%.`
        : `First-try share went ${later > earlier ? 'up' : 'down'} from ${String(earlier)}% to ${String(later)}% this week.`;
  return (
    <Panel padding="md" className="space-y-3">
      <h2 className="text-style-heading">Is more work getting through first try?</h2>
      <p className="text-style-caption">
        {direction} Finished runs per day, last {DAYS} days.
      </p>
      <ol
        className="grid h-48 items-end gap-1 border-b border-border-strong"
        style={{ gridTemplateColumns: `repeat(${String(DAYS)}, minmax(0, 1fr))` }}>
        {days.map((day) => {
          const total = day.firstRound + day.sentBack + day.failed;
          const words = PARTS.map(({ key, label }) => `${String(day[key])} ${label.toLowerCase()}`).join(', ');
          return (
            <li
              key={day.day}
              aria-label={`${shortDay(day.day)}: ${total === 0 ? 'no finished runs' : words}`}
              title={words}
              className="flex h-full flex-col justify-end">
              {total > 0 && <span className="text-center text-style-caption font-bold">{total}</span>}
              <div className="flex flex-col-reverse gap-0.5 overflow-hidden" style={{ height: `${String((85 * total) / peak)}%` }}>
                {PARTS.filter(({ key }) => day[key] > 0).map(({ key, colour }) => (
                  <div key={key} className={colour} style={{ flexGrow: day[key] }} />
                ))}
              </div>
            </li>
          );
        })}
      </ol>
      <AxisLabels className="gap-1" labels={days.map((day) => ({ key: day.day, text: shortDay(day.day), dateTime: day.day }))} />
      <ul className="flex flex-wrap gap-3 text-style-caption">
        {PARTS.map(({ key, label, colour }) => (
          <li key={key} className="flex items-center gap-1.5">
            <span className={cx('size-3', colour)} />
            {label}
          </li>
        ))}
      </ul>
    </Panel>
  );
}
