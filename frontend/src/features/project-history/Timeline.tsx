import { useEffect, useId, useRef, useState } from 'react';
import { Undo2 } from 'lucide-react';
import { formatTokens } from '@/domain/format';
import { formatDay } from '@/domain/history';
import { attribution, blockerReason, rolledBackNote, ROLLBACK_PROJECT, type HistoryRow, type TimelineDay } from '@/domain/rollback';
import { useRollbacksStore } from '@/store/rollbacks';
import { useRunsStore } from '@/store/runs';
import { Button } from '@/ui';
import { HistoryEntryItem } from './HistoryEntryItem';
import { HistoryRowShell } from './HistoryRowShell';
import { RollbackDialog } from './RollbackDialog';

const titleOf = (row: HistoryRow) => (row.kind === 'change' ? row.entry.title : row.title);
const blockerOf = (row: HistoryRow) => (row.kind === 'change' && row.offered ? row.entry.rollbackBlocker : undefined);

function TimelineRow({
  row,
  withActions,
  pointed,
  takesFocus,
  onTookFocus,
  onOpenRun,
  onAsk,
}: {
  row: HistoryRow;
  withActions: boolean;
  pointed: boolean;
  takesFocus: boolean;
  onTookFocus: () => void;
  onOpenRun: (runId: string) => void;
  onAsk: (row: HistoryRow) => void;
}) {
  const { runs } = useRunsStore();
  const { failures } = useRollbacksStore();
  const reasonId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const item = useRef<HTMLLIElement>(null);
  const shownOnce = useRef(false);
  useEffect(() => {
    if (pointed && !shownOnce.current) item.current?.focus();
    shownOnce.current = pointed;
  }, [pointed]);
  useEffect(() => {
    if (!takesFocus) return;
    button.current?.focus();
    onTookFocus();
  }, [takesFocus, onTookFocus]);
  const blocker = blockerOf(row);
  const reason = blocker ? blockerReason(blocker) : row.offered ? failures[row.id] : undefined;
  const action = !withActions ? undefined : row.offered ? (
    <Button
      ref={button}
      aria-label={`Rollback ${titleOf(row)}`}
      aria-describedby={reason ? reasonId : undefined}
      disabled={blocker !== undefined}
      onClick={() => onAsk(row)}>
      Rollback
    </Button>
  ) : null;
  const note = (
    <>
      {reason ? (
        <p id={reasonId} className="text-style-caption">
          {reason}
        </p>
      ) : null}
      {row.rolledBack ? <p className="text-style-caption">{rolledBackNote(row.rolledBack)}</p> : null}
    </>
  );

  if (row.kind === 'change') {
    const run = runs.find((item) => item.id === row.entry.runId);
    return <HistoryEntryItem entry={row.entry} run={run} onOpenRun={onOpenRun} action={action} note={note} />;
  }
  return (
    <HistoryRowShell
      ref={item}
      pointed={pointed}
      mark={
        <span aria-hidden="true" className="absolute top-0.5 -left-2 bg-surface text-danger-text">
          <Undo2 size={15} strokeWidth={2.5} />
        </span>
      }
      date={row.date}
      time={row.time}
      title={row.title}
      action={action}>
      <p className="text-style-caption wrap-anywhere">{attribution(row.rollback)}</p>
      {note}
    </HistoryRowShell>
  );
}

export function Timeline({
  days,
  pointedId,
  onOpenRun,
}: {
  days: readonly TimelineDay[];
  pointedId?: string;
  onOpenRun: (runId: string) => void;
}) {
  const { rollBack } = useRollbacksStore();
  const [asked, setAsked] = useState<HistoryRow | null>(null);
  const [rolledBackId, setRolledBackId] = useState<string | null>(null);
  const withActions = days.some((day) =>
    day.rows.some((row) => (row.kind === 'change' ? row.entry.projectId : row.rollback.projectId) === ROLLBACK_PROJECT),
  );

  return (
    <div className="@container min-w-0 space-y-3">
      {days.map((day) => (
        <section key={day.date} aria-label={formatDay(day.date)}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 pb-2">
            <h2 className="text-style-heading">{formatDay(day.date)}</h2>
            <span className="text-style-caption tabular-nums">{formatTokens(day.tokens)} tokens</span>
          </div>
          <ol>
            {day.rows.map((row) => (
              <TimelineRow
                key={row.id}
                row={row}
                withActions={withActions}
                pointed={row.id === pointedId}
                takesFocus={row.kind === 'rollback' && row.rollback.target === rolledBackId}
                onTookFocus={() => setRolledBackId(null)}
                onOpenRun={onOpenRun}
                onAsk={setAsked}
              />
            ))}
          </ol>
        </section>
      ))}
      {asked ? (
        <RollbackDialog
          title={titleOf(asked)}
          onClose={() => setAsked(null)}
          onRollBack={(reason) => {
            const target =
              asked.kind === 'change'
                ? { id: asked.id, projectId: asked.entry.projectId, failure: asked.entry.rollbackFailure }
                : { id: asked.id, projectId: asked.rollback.projectId };
            rollBack(target, reason);
            setRolledBackId(asked.id);
            setAsked(null);
          }}
        />
      ) : null}
    </div>
  );
}
