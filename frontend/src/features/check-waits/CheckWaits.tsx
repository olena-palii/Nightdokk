import { LONG_WAIT_MINUTES, projectWaits, type AreaWait, type CheckWait } from '@/domain/checkWaits';
import { formatMinutes } from '@/domain/format';
import { PERIOD_DAYS } from '@/domain/pullRequestInsights';
import { PERIOD_WORDS } from '@/features/period-switch/periodWords';
import { useProjectsStore } from '@/store/projects';
import { WaitHistory } from './WaitHistory';
import { countPushes } from './countPushes';
import { PeriodHeading, type PeriodProps } from '@/features/period-switch/PeriodHeading';
import { EmptyState, Panel, cx } from '@/ui';

const percent = (part: number, whole: number) => `${String((100 * part) / whole)}%`;

const ROW = 'grid grid-cols-[3.75rem_minmax(0,1fr)_2.5rem_2.75rem] gap-2 text-style-caption tabular-nums';

function changeOf(change: number | null): { text: string; className?: string } {
  if (change === null) return { text: '—' };
  if (change === 0) return { text: 'same' };
  return change > 0
    ? { text: `+${formatMinutes(change)}`, className: 'text-danger-text' }
    : { text: `−${formatMinutes(-change)}`, className: 'text-success-text' };
}

function AreaRow({ wait, peak }: { wait: AreaWait; peak: number }) {
  const change = changeOf(wait.change);
  return (
    <li aria-label={wait.area} title={countPushes(wait.pushes)} className={cx(ROW, 'items-center')}>
      <span>{wait.area}</span>
      <span aria-hidden className="relative py-1.5">
        <span className="block bar-height-2">
          <span className={cx('block h-full', wait.tooLong ? 'chart-warn' : 'chart-rest')} style={{ width: percent(wait.minutes, peak) }} />
        </span>
        {peak >= LONG_WAIT_MINUTES && (
          <span className="absolute inset-y-0 border-l border-dashed border-heading" style={{ left: percent(LONG_WAIT_MINUTES, peak) }} />
        )}
      </span>
      <b className="text-right text-heading">
        {formatMinutes(wait.minutes)}
        {wait.tooLong && <span className="sr-only"> too long</span>}
      </b>
      <span className={cx('text-right', change.className)}>{change.text}</span>
    </li>
  );
}

function Scale({ peak }: { peak: number }) {
  const reachesLong = peak >= LONG_WAIT_MINUTES;
  const roomForPeak = !reachesLong || LONG_WAIT_MINUTES / peak < 0.6;
  return (
    <div aria-hidden className={ROW}>
      <span className="chart-tick relative col-start-2 h-4">
        <span className="absolute left-0">0</span>
        {reachesLong && (
          <span className="absolute -translate-x-1/2" style={{ left: percent(LONG_WAIT_MINUTES, peak) }}>
            {formatMinutes(LONG_WAIT_MINUTES)}
          </span>
        )}
        {roomForPeak && <span className="absolute right-0">{formatMinutes(peak)}</span>}
      </span>
    </div>
  );
}

export function CheckWaits({ waits, period, onPeriodChange }: PeriodProps & { waits: readonly CheckWait[] }) {
  const { projects } = useProjectsStore();
  const nameOf = (projectId: string) => projects.find(({ id }) => id === projectId)?.name ?? projectId;
  const projectIds = [...new Set(waits.map(({ projectId }) => projectId))];
  const words = PERIOD_WORDS[period];
  const rows = projectWaits(waits, PERIOD_DAYS[period]);
  return (
    <Panel padding="md" className="@container space-y-3">
      <PeriodHeading title="How long do you wait for CI?" period={period} onPeriodChange={onPeriodChange} />
      {rows.length === 0 ? (
        <EmptyState>No CI checks {words.now}.</EmptyState>
      ) : (
        <>
          <p className="text-style-caption">
            Average per push {words.now}, and the change from {words.before}. Orange is {LONG_WAIT_MINUTES} minutes or more.
          </p>
          <ul className="grid grid-cols-1 gap-3 @2xl:grid-cols-2 @4xl:grid-cols-3">
            {rows.map(({ projectId, areas }) => {
              const name = nameOf(projectId);
              const peak = Math.max(1, ...areas.map(({ minutes }) => minutes));
              return (
                <Panel as="li" key={projectId} padding="sm" className="min-w-0 space-y-1">
                  <h3 className="text-style-subheading">{name}</h3>
                  <ul aria-label={`CI wait in ${name}`}>
                    {areas.map((wait) => (
                      <AreaRow key={wait.area} wait={wait} peak={peak} />
                    ))}
                  </ul>
                  <Scale peak={peak} />
                </Panel>
              );
            })}
          </ul>
        </>
      )}
      {projectIds.length > 0 && <WaitHistory waits={waits} projects={projectIds.map((id) => ({ value: id, label: nameOf(id) }))} />}
    </Panel>
  );
}
