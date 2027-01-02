import { useMemo } from 'react';
import type { SessionLogStore } from '@/store/sessionLog';
import { sessionLog } from './sessionLog';
import { useEventStream } from './useEventStream';

export function useApiSessionLog(sessionId: string | null, shown: boolean): SessionLogStore {
  const { events } = useEventStream(sessionId, shown);
  return useMemo(() => ({ log: sessionLog(events) }), [events]);
}
