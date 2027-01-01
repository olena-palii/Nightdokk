import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { type SSEStreamingApi, streamSSE } from 'hono/streaming';
import type { StartGate } from '../app/starting.ts';
import type { Log } from '../core/log.ts';
import type { EventRepositoryPort, SessionRepositoryPort } from '../core/repositories.ts';
import type { Session } from '../core/session.ts';
import { TERMINAL_STATES } from '../core/stateMachine.ts';

const SIGN_OF_LIFE_MS = 15_000;
const LOOK_EVERY_MS = 250;

export interface LiveEventParts {
  readonly sessions: Pick<SessionRepositoryPort, 'getSession'>;
  readonly events: Pick<EventRepositoryPort, 'listEvents'>;
  readonly starts: Pick<StartGate, 'isStopping'>;
  readonly log: Log;
}

function isOver({ orchestrator, state, archived_at }: Session): boolean {
  const mayWorkAgain = orchestrator !== null && state === 'completed';
  return (TERMINAL_STATES.has(state) && !mayWorkAgain) || archived_at !== null;
}

export function lastEventId(c: Context): number {
  const text = c.req.header('last-event-id') ?? '0';
  const id = /^[+-]?\d+$/.test(text) ? Number(text) : Number.NaN;
  if (!Number.isSafeInteger(id)) throw new HTTPException(400, { message: 'Invalid Last-Event-ID' });
  return id;
}

async function sendEvents(stream: SSEStreamingApi, parts: LiveEventParts, sessionId: string, afterId: number): Promise<void> {
  const isEnded = (): boolean => parts.starts.isStopping || stream.aborted;
  let cursor = afterId;
  let sentAt = performance.now();
  while (!isEnded()) {
    const sessionBeforeEvents = parts.sessions.getSession(sessionId);
    for (const event of parts.events.listEvents(sessionId, { afterId: cursor })) {
      if (isEnded()) return;
      cursor = event.id;
      await stream.writeSSE({ id: String(event.id), data: JSON.stringify(event) });
      sentAt = performance.now();
    }
    if (isOver(sessionBeforeEvents)) {
      await stream.writeSSE({ event: 'over', data: '{}' });
      return;
    }
    if (performance.now() - sentAt >= SIGN_OF_LIFE_MS) {
      await stream.writeSSE({ event: 'alive', data: '{}' });
      sentAt = performance.now();
    }
    await stream.sleep(LOOK_EVERY_MS);
  }
}

export function streamEvents(c: Context, parts: LiveEventParts, sessionId: string, afterId: number): Response {
  c.header('X-Accel-Buffering', 'no');
  return streamSSE(c, async (stream) => {
    try {
      await sendEvents(stream, parts, sessionId, afterId);
    } catch (error) {
      parts.log.error(`The live events of session ${sessionId} ended early`, error);
    }
  });
}
