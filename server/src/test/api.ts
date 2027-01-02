import { vi } from 'vitest';
import type { ReplyFile, SessionActions } from '../app/sessions.ts';
import { createApi } from '../api/app.ts';
import { healthRoutes } from '../api/health.ts';
import { sessionRoutes } from '../api/sessions.ts';
import { NotFoundError } from '../core/errors.ts';
import { DomainEvent } from '../core/events.ts';
import { create } from '../core/model.ts';
import type { Session } from '../core/session.ts';
import { aSession, ID, NOW } from './samples.ts';

export const eventOf = (id: number): DomainEvent =>
  create(DomainEvent, { id, session_id: ID, kind: 'tool_call', payload_json: `{"name":"step ${String(id)}"}`, created_at: NOW });

export function pretendApi() {
  const world = {
    session: aSession({ state: 'running' }),
    events: [] as DomainEvent[],
    starts: { isStopping: false },
    looks: 0,
    onLook: (): void => undefined,
    afterList: (): void => undefined,
  };
  const getSession = (id: string): Session => {
    world.looks += 1;
    world.onLook();
    if (id !== world.session.id) throw new NotFoundError(`Session not found: ${id}`);
    return world.session;
  };
  const listEvents = (_id: string, { afterId = 0 } = {}): DomainEvent[] => {
    const found = world.events.filter(({ id }) => id > afterId);
    world.afterList();
    return found;
  };
  const actions = {
    create: vi.fn<SessionActions['create']>(() => Promise.resolve(world.session)),
    cancel: vi.fn<SessionActions['cancel']>(() => world.session),
    archive: vi.fn<SessionActions['archive']>(() => world.session),
    reply: vi.fn<SessionActions['reply']>(() => Promise.resolve(world.session)),
    acknowledgeStop: vi.fn<SessionActions['acknowledgeStop']>(() => world.session),
  };
  const log = { info: vi.fn(), warning: vi.fn(), error: vi.fn() };
  const app = createApi({
    startId: 'this start',
    log,
    routes: [
      healthRoutes({ version: '1.2.3', flags: { audio_notifications: false } }),
      sessionRoutes({
        sessions: { getSession },
        events: { listEvents },
        starts: world.starts,
        actions,
        log,
      }),
    ],
  });
  return { app, world, actions, log };
}

export const textOfFile = ({ content }: ReplyFile): string => new TextDecoder().decode(content);
