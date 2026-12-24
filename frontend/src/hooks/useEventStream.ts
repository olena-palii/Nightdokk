import { useEffect, useState } from 'react';
import { api } from '@/api/client';
import { parseSessionEvent } from '@/api/events';
import type { SessionEvent, SessionState } from '@/api/types';

const FINAL_STATES: readonly SessionState[] = ['completed', 'failed', 'cancelled'];

export interface RejectedEvent {
  problem: string;
  data: string;
}

interface Stream {
  sessionId: string;
  events: SessionEvent[];
  rejected: RejectedEvent[];
}

const emptyStream = (sessionId: string): Stream => ({ sessionId, events: [], rejected: [] });

function withEvent(stream: Stream, event: SessionEvent): Stream {
  return stream.events.some(({ id }) => id === event.id) ? stream : { ...stream, events: [...stream.events, event] };
}

function withRejected(stream: Stream, rejected: RejectedEvent): Stream {
  return stream.rejected.some(({ data }) => data === rejected.data) ? stream : { ...stream, rejected: [...stream.rejected, rejected] };
}

function endsStream(event: SessionEvent): boolean {
  return event.kind === 'state_changed' && 'state' in event.payload && FINAL_STATES.includes(event.payload.state);
}

export function useEventStream(sessionId: string) {
  const [stream, setStream] = useState(() => emptyStream(sessionId));

  useEffect(() => {
    const source = api.eventStream(sessionId);
    const update = (change: (stream: Stream) => Stream) =>
      setStream((previous) => change(previous.sessionId === sessionId ? previous : emptyStream(sessionId)));
    source.addEventListener('message', ({ data }: MessageEvent<string>) => {
      const event = parseSessionEvent(data, sessionId);
      if ('problem' in event) {
        console.error(`Live event rejected: ${event.problem}`, data);
        update((previous) => withRejected(previous, { problem: event.problem, data }));
        return;
      }
      update((previous) => withEvent(previous, event));
      if (endsStream(event)) source.close();
    });
    return () => source.close();
  }, [sessionId]);

  return stream.sessionId === sessionId ? stream : emptyStream(sessionId);
}
