import type { ReactNode } from 'react';
import { listedSignal, shortId } from '@/domain/listedRuns';
import { sessionStatus, sessionTrouble, type ListedSession } from '@/domain/listedSessions';
import type { SessionDetailTab } from '@/domain/sessionAddress';
import { ArchiveButton } from '@/features/archive-session/ArchiveButton';
import type { Decision } from '@/features/quick-decision/RunDecision';
import { RecordLink } from '@/features/linked-text/RecordLink';
import { WorkFacts } from '@/features/run-facts/WorkFacts';
import { HeadFrame } from '@/features/run-head/HeadFrame';
import { RunPanelFrame } from '@/features/run-panel/RunPanelFrame';
import { useSessionsStore } from '@/store/sessions';
import { Button, EmptyState, Panel, type TabItem } from '@/ui';
import { SessionChat } from './SessionChat';

export interface OpenedSessionProps {
  sessionId: string;
  tab: SessionDetailTab;
  onTabChange: (tab: SessionDetailTab) => void;
  level: 1 | 2;
  actions: ReactNode;
}

const canArchive = ({ step, archived_at, archiving }: ListedSession) => step === null && archived_at === null && !archiving;
const asks = (session: ListedSession) => canArchive(session) && session.question !== null;

function tabsOf(session: ListedSession, tab: SessionDetailTab): readonly TabItem<SessionDetailTab>[] {
  return [
    { id: 'chat', label: 'Chat', count: asks(session) && tab !== 'chat' ? 1 : undefined },
    { id: 'overview', label: 'Overview' },
  ];
}

function questionBar(session: ListedSession, tab: SessionDetailTab, onOpenChat: () => void): Decision | null {
  if (!asks(session) || tab === 'chat') return null;
  return {
    pinned: true,
    actionable: false,
    content: null,
    expandLabel: null,
    text: `The agent asks: ${session.question?.prompt ?? ''}`,
    quick: (
      <Button size="sm" variant="primary" onClick={onOpenChat}>
        Answer in chat
      </Button>
    ),
  };
}

function SessionHead({ session, level, actions }: { session: ListedSession } & Pick<OpenedSessionProps, 'level' | 'actions'>) {
  const { label } = listedSignal(session);
  const { text } = sessionStatus(session);
  return (
    <HeadFrame
      title={session.title}
      level={level}
      actions={
        <>
          {canArchive(session) && <ArchiveButton key={session.id} sessionId={session.id} />}
          {actions}
        </>
      }
      agent={session.agent}
      meta={
        <>
          <span className="text-style-code text-text-faint" title={session.id}>
            {shortId(session.id)}
          </span>
          {session.step && (
            <RecordLink to={{ page: 'run', runId: session.step.runId, tab: null }}>
              {shortId(session.step.runId)} · {session.step.name}
            </RecordLink>
          )}
        </>
      }
      progress={{ text: label, stages: null }}
      trouble={sessionTrouble(session)}
      now={text === label ? null : text}
    />
  );
}

export function OpenedSession({ sessionId, tab, onTabChange, level, actions }: OpenedSessionProps) {
  const { sessions, answered, connection } = useSessionsStore();
  const session = sessions.find(({ id }) => id === sessionId);
  if (!session) {
    const unread = connection === 'offline' ? 'The session could not be loaded.' : 'Loading…';
    return (
      <Panel className="run-panel">
        {actions && <div className="flex justify-end gap-1 px-3 py-2">{actions}</div>}
        <EmptyState>{answered ? `Session ${sessionId} was not found.` : unread}</EmptyState>
      </Panel>
    );
  }
  return (
    <RunPanelFrame
      runId={session.id}
      head={<SessionHead session={session} level={level} actions={actions} />}
      tabs={tabsOf(session, tab)}
      active={tab}
      onTabChange={onTabChange}
      fills={tab === 'chat'}
      decision={questionBar(session, tab, () => onTabChange('chat'))}>
      {tab === 'chat' ? (
        <SessionChat session={session} />
      ) : (
        <WorkFacts tags={session.tags} branch={session.branch} files={{ sessionId: session.id, changedAt: session.updated_at }} />
      )}
    </RunPanelFrame>
  );
}
