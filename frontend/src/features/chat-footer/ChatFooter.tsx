import type { ReactNode } from 'react';
import { canWrite } from '@/domain/sessions';
import type { Run } from '@/domain/types';
import { RecordLink } from '@/features/linked-text/LinkedText';

export function ChatFooter({ run, composer }: { run: Run; composer: ReactNode }) {
  if (run.agentOf) return <CoordinatorNote runId={run.agentOf.runId} />;
  const origin = run.origin ?? 'nightdokk';
  if (origin !== 'nightdokk') return <ReadOnlyNote origin={origin} />;
  if (!canWrite(run)) {
    const reason = run.archived ? 'Archived' : 'Session ended';
    return <p className="border-t border-divider pt-3 text-style-caption">{reason} · Read-only conversation</p>;
  }
  return composer;
}

function CoordinatorNote({ runId }: { runId: string }) {
  return (
    <p className="border-t border-divider pt-3 text-style-caption">
      Read-only. Write to the run’s coordinator instead, in <RecordLink to={{ page: 'run', runId, tab: 'chat' }}>{runId}</RecordLink>.
    </p>
  );
}

function ReadOnlyNote({ origin }: { origin: Exclude<NonNullable<Run['origin']>, 'nightdokk'> }) {
  return (
    <p className="border-t border-divider pt-3 text-style-caption">
      Started in {origin === 'claude-desktop' ? 'Claude Desktop' : 'a terminal'} · Nightdokk shows it read-only; write to it there.
    </p>
  );
}
