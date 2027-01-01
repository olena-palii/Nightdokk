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
  sessionId: string | null;
  events: readonly SessionEvent[];
  rejected: readonly RejectedEvent[];
}

const SHOW_EVERY_MS = 100;
const SILENT_MS = 45_000;

const emptyStream = (sessionId: string | null): Stream => ({ sessionId, events: [], rejected: [] });

function withEvents(stream: Stream, arrived: readonly SessionEvent[]): Stream {
  const events = [...stream.events];
  for (const event of arrived) if (event.id > (events.at(-1)?.id ?? 0)) events.push(event);
  return events.length === stream.events.length ? stream : { ...stream, events };
}

function withRejected(stream: Stream, rejected: RejectedEvent): Stream {
  return stream.rejected.some(({ data }) => data === rejected.data) ? stream : { ...stream, rejected: [...stream.rejected, rejected] };
}

function endsStream(event: SessionEvent): boolean {
  return event.kind === 'state_changed' && 'state' in event.payload && FINAL_STATES.includes(event.payload.state);
}

export function useEventStream(sessionId: string | null, shown = true) {
  const [stream, setStream] = useState(() => emptyStream(sessionId));

  useEffect(() => {
    if (sessionId === null || !shown) return undefined;
    let source: EventSource;
    let silence: ReturnType<typeof setTimeout> | undefined;
    let arrived: SessionEvent[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = (change: (stream: Stream) => Stream) =>
      setStream((previous) => change(previous.sessionId === sessionId ? previous : emptyStream(sessionId)));
    const showArrived = () => {
      const events = arrived;
      arrived = [];
      timer = undefined;
      update((previous) => withEvents(previous, events));
    };
    const expectSign = () => {
      clearTimeout(silence);
      silence = setTimeout(() => {
        source.close();
        connect();
        expectSign();
      }, SILENT_MS);
    };
    const receive = ({ data }: MessageEvent<string>) => {
      if (silence !== undefined) expectSign();
      const event = parseSessionEvent(data, sessionId);
      if ('problem' in event) {
        console.error(`Live event rejected: ${event.problem}`, data);
        update((previous) => withRejected(previous, { problem: event.problem, data }));
        return;
      }
      arrived.push(event);
      timer ??= setTimeout(showArrived, SHOW_EVERY_MS);
      if (endsStream(event)) {
        clearTimeout(silence);
        source.close();
      }
    };
    const connect = () => {
      source = api.eventStream(sessionId);
      source.addEventListener('open', expectSign);
      source.addEventListener('alive', expectSign);
      source.addEventListener('message', receive);
    };
    connect();
    return () => {
      clearTimeout(timer);
      clearTimeout(silence);
      source.close();
    };
  }, [sessionId, shown]);

  return stream.sessionId === sessionId ? stream : emptyStream(sessionId);
}
