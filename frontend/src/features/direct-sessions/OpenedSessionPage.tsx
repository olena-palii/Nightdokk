import type { SessionDetailTab } from '@/domain/sessionAddress';
import { ConnectionNote } from '@/features/connection-note/ConnectionNote';
import { useSessionsStore } from '@/store/sessions';
import { BackRow, PageHeadTrailing } from '@/ui';
import { OpenedSession } from './OpenedSession';

export interface OpenedSessionPageProps {
  sessionId: string;
  tab: SessionDetailTab;
  onTabChange: (tab: SessionDetailTab) => void;
  onBack: () => void;
}

export function OpenedSessionPage({ onBack, ...session }: OpenedSessionPageProps) {
  const { connection, answered } = useSessionsStore();
  return (
    <div className="run-full-view flex h-full min-h-0 flex-col gap-3">
      <BackRow destination="Sessions" onBack={onBack} trailing={<PageHeadTrailing />} />
      {connection === 'offline' && <ConnectionNote last={answered ? 'state' : null} />}
      <OpenedSession {...session} level={1} actions={null} />
    </div>
  );
}
