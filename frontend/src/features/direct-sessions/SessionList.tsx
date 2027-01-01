import { listedSignal, localDay, shortId } from '@/domain/listedRuns';
import { archiveDay, sessionStatus, showsFailure, type ListedSession } from '@/domain/listedSessions';
import type { SessionTab } from '@/domain/route';
import { RowTitle } from '@/features/row-list/RowTitle';
import { RowLink } from '@/features/row-parts/RowLink';
import { StateIcon } from '@/features/row-parts/StateIcon';
import { StatusText } from '@/features/run-list/rowCells';
import { RunTable } from '@/features/run-list/RunTable';
import { TimeCell } from '@/features/time-tokens/TimeCell';
import { useNow } from '@/ui';

export interface SessionListProps {
  sessions: readonly ListedSession[];
  tab: SessionTab;
  selectedId: string | undefined;
  onSelect: (id: string) => void;
  onOpenRun: (runId: string) => void;
}

export function SessionList({ sessions, tab, selectedId, onSelect, onOpenRun }: SessionListProps) {
  const now = useNow();
  return (
    <RunTable
      rows={sessions}
      nameLabel="Session"
      timeLabel="Time · Tokens"
      cells={{
        state: (session) => <StateIcon {...listedSignal(session)} />,
        id: (session) => <span title={session.id}>{shortId(session.id)}</span>,
        name: ({ id, title, step }) => (
          <div className="run-row-name">
            <RowTitle title={title} onSelect={() => onSelect(id)} />
            {step && (
              <span className="run-row-pr">
                <RowLink title={`Open run ${step.runId}`} onClick={() => onOpenRun(step.runId)}>
                  <span className="text-style-code whitespace-nowrap">{shortId(step.runId)}</span>
                </RowLink>
              </span>
            )}
          </div>
        ),
        status: (session) => <StatusText {...sessionStatus(session)} failed={showsFailure(session)} />,
        time: (session) => <TimeCell work={session} now={now} />,
      }}
      days={tab === 'archived' ? { dayOf: archiveDay, today: localDay(new Date(now)) } : undefined}
      selectedId={selectedId}
      onSelect={onSelect}
    />
  );
}
