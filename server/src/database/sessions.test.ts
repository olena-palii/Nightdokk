import { expect, it } from 'vitest';
import { z } from 'zod';
import { InvalidTransitionError, NotFoundError } from '../core/errors.ts';
import { InvalidDataError } from '../core/model.ts';
import { changeSession, type Session } from '../core/session.ts';
import { later } from '../core/time.ts';
import { aSession, ID, idOf, NOW, runFields } from '../test/samples.ts';
import { anotherSession, storedSession } from '../test/storedSession.ts';
import { SqliteActionRepository } from './actions.ts';
import { SqliteArtifactRepository } from './artifacts.ts';
import type { Database } from './database.ts';
import { SqliteEventRepository } from './events.ts';
import { SqliteSessionRepository } from './sessions.ts';
import { inserted, sql } from './sql.ts';

function stored() {
  const { database, session } = storedSession();
  return { database, session, sessions: new SqliteSessionRepository(database) };
}

const idsOf = (sessions: readonly Session[]) => sessions.map(({ id }) => id);

const addRun = (database: Database, id: string) =>
  database.run(sql`INSERT INTO orchestrator_runs ${inserted({ ...z.record(z.string(), z.string()).parse(runFields), id })}`);

it('session round trip and tag filter', () => {
  const { session, sessions } = stored();
  expect(sessions.getSession(session.id)).toEqual(session);
  expect(sessions.listSessions({ projectId: session.project_id, tag: 'before' })).toEqual([session]);
  expect(sessions.listSessions({ projectId: idOf(9) })).toEqual([]);
  expect(sessions.listSessions({ tag: 'after' })).toEqual([]);
  const paused = aSession({ state: 'paused_limit', paused_limit: { resume_at: later(NOW, 3_600_000) } });
  sessions.updateSession(paused);
  expect(sessions.listSessions({ state: 'queued' })).toEqual([]);
  expect(sessions.listSessions({ state: 'paused_limit', tag: 'before' })).toEqual([paused]);
});

it('every field of a session comes back', () => {
  const { database, sessions } = stored();
  addRun(database, idOf(2));
  const full = aSession({
    id: idOf(3),
    orchestrator: { run_id: idOf(2), step_id: 'review' },
    branch_name: `nightdokk/${idOf(2)}`,
    title: 'Їжак',
    provider: 'claude',
    agent: 'reviewer',
    mode: 'plan',
    source_ref: 'develop',
    state: 'failed',
    archived_at: later(NOW, 1),
    provider_session_id: 'conversation',
    container_id: 'container',
    needs_graphics: true,
    pinned: true,
    stream_line_offset: 12,
    branch_fetch: { kind: 'failed', at: later(NOW, 2), error: 'no space' },
    stop: { number: 3, kind: 'stalled', acknowledged: true },
    stop_count: 3,
    recovery: { retries: 2, limit_reset: later(NOW, 3), problem: { kind: 'overloaded', error: 'busy' } },
    last_activity_at: later(NOW, 4),
    open_tool_calls: 5,
    error_message: 'It broke',
    started_at: later(NOW, 5),
    finished_at: later(NOW, 6),
    updated_at: later(NOW, 7),
  });
  sessions.createSession(full);
  expect(sessions.getSession(full.id)).toEqual(full);
  const asking = anotherSession(4, { state: 'waiting_input', question_id: 7 });
  sessions.createSession(asking);
  expect(sessions.getSession(asking.id)).toEqual(asking);
});

it('illegal session update is rejected and never stored', () => {
  const { session, sessions } = stored();
  const illegal: object[] = [
    { state: 'paused_limit' },
    { paused_limit: { resume_at: NOW } },
    { state: 'no_such_state' },
    { branch_name: 'feature/wrong' },
    { stream_line_offset: -1 },
    { branch_fetch: { kind: 'fetched', at: NOW } },
    { no_such_field: 1 },
  ];
  for (const update of illegal) {
    let refusal: unknown;
    try {
      sessions.updateSession(changeSession(session, update));
    } catch (error) {
      refusal = error;
    }
    expect(
      [InvalidDataError, InvalidTransitionError].some((kind) => refusal instanceof kind),
      JSON.stringify(update),
    ).toBe(true);
  }
  expect(sessions.getSession(session.id)).toEqual(session);
});

it('a copy of a session cannot skip its lifecycle', () => {
  const { session } = stored();
  expect(() => changeSession(session, { state: 'completed' })).toThrow(InvalidTransitionError);
  const moved = changeSession(session, { state: 'provisioning' });
  expect(changeSession(moved, { title: 'Renamed' }).state).toBe('provisioning');
});

it('two steps of one run can share a tag', () => {
  const { database, sessions } = stored();
  addRun(database, idOf(2));
  const steps = ['one', 'two'].map((step_id, index) =>
    anotherSession(index + 3, { branch_name: `nightdokk/${idOf(2)}`, orchestrator: { run_id: idOf(2), step_id } }),
  );
  for (const step of steps) sessions.createSession(step, ['shared', 'shared']);
  expect(idsOf(sessions.listSessions({ tag: 'shared' }))).toEqual(idsOf(steps));
  expect(database.all(sql`SELECT tag FROM run_tags WHERE run_id = ${idOf(2)}`)).toEqual([{ tag: 'shared' }]);
});

it('a session that does not exist is not found', () => {
  const { sessions } = stored();
  expect(() => sessions.getSession(idOf(9))).toThrow(new NotFoundError(`Session not found: ${idOf(9)}`));
  expect(() => sessions.updateSession(anotherSession(9))).toThrow(new NotFoundError(`Session not found: ${idOf(9)}`));
});

it('a session that cannot be created leaves no tags', () => {
  const { database, sessions } = stored();
  expect(() => sessions.createSession(anotherSession(2, { node_id: idOf(9) }), ['lost'])).toThrow('FOREIGN KEY');
  expect(database.all(sql`SELECT tag FROM run_tags`)).toEqual([{ tag: 'before' }]);
});

it('lists sessions from the oldest to the newest', () => {
  const { session, sessions } = stored();
  for (const number of [4, 2, 3]) sessions.createSession(anotherSession(number));
  expect(idsOf(sessions.listSessions())).toEqual([session.id, idOf(2), idOf(3), idOf(4)]);
});

it('lists only paused sessions that nobody closes as resumable', () => {
  const { database, sessions } = stored();
  const actions = new SqliteActionRepository(database);
  const paused = { state: 'paused_limit', paused_limit: { resume_at: NOW } } as const;
  for (const number of [6, 5, 4, 3, 2]) sessions.createSession(anotherSession(number, number === 2 ? {} : paused));
  actions.saveClosing(idOf(3), 'cancel', NOW);
  actions.saveClosing(idOf(4), 'archive', NOW);
  sessions.createSession(anotherSession(7, { ...paused, archived_at: NOW }));
  expect(idsOf(sessions.listResumableSessions())).toEqual([idOf(5), idOf(6)]);
});

it('lists running sessions, also those that are closed', () => {
  const { database, sessions } = stored();
  for (const number of [2, 3]) sessions.createSession(anotherSession(number, { state: 'running' }));
  new SqliteActionRepository(database).saveClosing(idOf(2), 'cancel', NOW);
  expect(idsOf(sessions.listRunningSessions()).sort()).toEqual([idOf(2), idOf(3)]);
});

it('lists sessions that are over and whose branch nobody fetched', () => {
  const { database, sessions } = stored();
  const fetched = { kind: 'fetched', at: NOW, head: null } as const;
  sessions.createSession(anotherSession(7, { state: 'cancelled' }));
  sessions.createSession(anotherSession(2, { state: 'completed' }));
  sessions.createSession(anotherSession(3, { state: 'completed', branch_fetch: fetched }));
  sessions.createSession(anotherSession(4, { state: 'failed' }));
  sessions.createSession(anotherSession(5, { state: 'paused_user', archived_at: NOW }));
  sessions.createSession(anotherSession(6, { state: 'completed' }));
  sessions.createSession(anotherSession(8, { state: 'waiting_input' }));
  new SqliteActionRepository(database).saveClosing(idOf(6), 'archive', NOW);
  expect(idsOf(sessions.listUnfetchedSessions())).toEqual([2, 4, 5, 7].map(idOf));
});

it.each([
  ['queued', true],
  ['provisioning', true],
  ['running', true],
  ['waiting_input', false],
  ['paused_user', false],
  ['completed', false],
  ['failed', false],
  ['cancelled', false],
] as const)('a session that is %s works: %s', (state, works) => {
  const { sessions } = stored();
  sessions.updateSession(aSession({ state }));
  expect(sessions.hasWorkingSession()).toBe(works);
});

it('the transaction of the sessions covers what other repositories write', () => {
  const { database, session, sessions } = stored();
  const events = new SqliteEventRepository(database);
  const fail = () =>
    sessions.transaction(() => {
      events.appendEvent(session.id, { kind: 'tool_call', payload: { name: 'lost' } }, NOW);
      sessions.updateSession(aSession({ title: 'Lost' }));
      throw new Error('stop');
    });
  expect(fail).toThrow('stop');
  expect(events.countEvents(session.id)).toBe(0);
  expect(sessions.getSession(ID)).toEqual(session);
});

it('reads its rows also after a later version added a column', () => {
  const { database, session, sessions } = stored();
  for (const table of ['sessions', 'events', 'artifacts', 'session_actions']) {
    database.runScript(`ALTER TABLE ${table} ADD COLUMN added_later TEXT NOT NULL DEFAULT 'new'`);
  }
  const events = new SqliteEventRepository(database);
  const event = events.appendEvent(session.id, { kind: 'tool_call', payload: { name: 'bash' } }, NOW);
  const artifacts = new SqliteArtifactRepository(database);
  const artifact = {
    id: ID,
    session_id: ID,
    direction: 'user_input',
    relative_path: 'a',
    mime_type: 'b',
    size_bytes: 1,
    created_at: NOW,
  } as const;
  artifacts.addArtifact(artifact);
  expect(sessions.listSessions()).toEqual([session]);
  expect(events.listEvents(session.id)).toEqual([event]);
  expect(artifacts.listArtifacts(session.id)).toEqual([artifact]);
});
