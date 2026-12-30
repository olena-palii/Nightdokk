import { logByDay, type LogEntry, type LogKind, type Manager } from '@/domain/managers';
import { dayHeading } from '@/domain/runDays';
import { RecordText } from '@/features/record-text/RecordText';
import { cx, EmptyState, FilterChips, Panel, StateMark, TONE_BLOCKS, useKeptChoice, type StatusTone } from '@/ui';

const KINDS: Record<LogKind, { filter: string; label: string; tone: StatusTone }> = {
  decision: { filter: "Manager's decision", label: 'Decision', tone: 'attention' },
  yours: { filter: 'Your decision', label: 'Your decision', tone: 'run' },
  blocker: { filter: 'Blocker', label: 'Blocker', tone: 'danger' },
  proof: { filter: 'Proof', label: 'Proof', tone: 'done' },
  event: { filter: 'Event', label: 'Event', tone: 'quiet' },
};
const KIND_IDS = Object.keys(KINDS) as LogKind[];
const KIND_FILTERS = KIND_IDS.map((id) => ({ id, label: KINDS[id].filter, tone: KINDS[id].tone }));

function Entry({ manager, entry }: { manager: Manager; entry: LogEntry }) {
  const { label, tone } = KINDS[entry.kind];
  return (
    <Panel as="li" className={cx('space-y-0.5 px-4 py-3 [overflow-wrap:anywhere]', TONE_BLOCKS[tone])}>
      <div className="flex items-baseline justify-between gap-3 text-style-caption text-text-secondary">
        <span className="inline-flex items-center gap-1.5">
          {entry.kind === 'proof' ? (
            <span className="state-color" data-phase="done">
              <StateMark state="done" />
            </span>
          ) : null}
          {label}
        </span>
        <span className="shrink-0 tabular-nums">
          {entry.time} · <RecordText manager={manager}>{entry.by}</RecordText>
        </span>
      </div>
      <p className="text-style-body">
        <RecordText manager={manager}>{entry.what}</RecordText>
      </p>
      <p className="text-style-body text-text-secondary">
        <RecordText manager={manager}>{entry.result}</RecordText>
      </p>
    </Panel>
  );
}

export function LogTab({ manager }: { manager: Manager }) {
  const [only, setOnly] = useKeptChoice(`${manager.id}-log`, KIND_IDS);
  const days = logByDay(manager.log.filter((entry) => only === null || entry.kind === only));
  return (
    <div className="max-w-3xl space-y-4">
      <FilterChips options={KIND_FILTERS} only={only} onChange={setOnly} />
      {days.length === 0 ? <EmptyState>Nothing of this kind yet.</EmptyState> : null}
      {days.map(({ day, entries }) => (
        <section key={day} aria-label={dayHeading(day).name} className="space-y-2">
          <h2>
            <span className="text-style-subheading">{dayHeading(day).name}</span>{' '}
            <span className="ml-1 text-style-caption">{dayHeading(day).date}</span>
          </h2>
          <ul className="space-y-2">
            {entries.map((entry) => (
              <Entry key={entry.id} manager={manager} entry={entry} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
