import type { ReactNode } from 'react';
import { takesMessages } from '@/domain/runMessages';
import type { Run } from '@/domain/types';
import { RecordLink } from '@/features/linked-text/RecordLink';

export function ChatFooter({ run, composer }: { run: Run; composer: ReactNode }) {
  if (run.agentOf) return <AgentSessionNote runId={run.agentOf.runId} />;
  const origin = run.origin ?? 'nightdokk';
  if (origin !== 'nightdokk') return <ReadOnlyNote origin={origin} />;
  if (!takesMessages(run)) {
    return <p className="border-t border-divider pt-3 text-style-caption">{closedReason(run)} · Read-only conversation</p>;
  }
  return composer;
}

function closedReason({ archived, pr, status }: Run): string {
  if (archived) return 'Archived';
  if (pr?.state === 'merged') return 'Merged';
  return status.state === 'cancelled' ? 'Cancelled' : 'Session ended';
}

function AgentSessionNote({ runId }: { runId: string }) {
  return (
    <p className="border-t border-divider pt-3 text-style-caption">
      Read-only. Write in the run’s chat instead, in <RecordLink to={{ page: 'run', runId, tab: 'chat' }}>{runId}</RecordLink>.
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
