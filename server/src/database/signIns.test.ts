import { expect, it } from 'vitest';
import type { Session } from '../core/session.ts';
import { later, type Time } from '../core/time.ts';
import { ID, idOf, NOW } from '../test/samples.ts';
import { anotherSession, emptyDatabase, storedSession } from '../test/storedSession.ts';
import { SqliteActionRepository } from './actions.ts';
import { SqliteSessionRepository } from './sessions.ts';
import { SqliteSignInRepository } from './signIns.ts';
import { sql } from './sql.ts';

const CAPACITY = 3;
const PAUSE = 2 * 60 * 1000;
const AFTER_PAUSE = later(NOW, PAUSE);
const QUEUED = idOf(99);

function stored(...states: readonly Partial<Session>[]) {
  const { database } = storedSession();
  const sessions = new SqliteSessionRepository(database);
  for (const [index, fields] of states.entries()) sessions.createSession(anotherSession(index + 2, fields));
  return { database, sessions, signIns: new SqliteSignInRepository(database, CAPACITY) };
}

const paused = (resume_at: Time): Partial<Session> => ({ state: 'paused_limit', paused_limit: { resume_at } });
const running: Partial<Session> = { state: 'running' };
const [SECOND, THIRD, FOURTH] = [idOf(2), idOf(3), idOf(4)];

function signedOut(...states: readonly Partial<Session>[]) {
  const all = stored(...states);
  all.signIns.noteStart(ID, 'codex');
  all.signIns.noteShown(ID, 'codex', false);
  return all;
}

it('nothing is known of a provider without an agent', () => {
  const signIns = new SqliteSignInRepository(emptyDatabase(), CAPACITY);
  expect(signIns.getSignIn('claude')).toEqual({ provider: 'claude', shown_by: 0, works: null, signed_in_at: 0 });
  expect(signIns.getPace('claude')).toEqual({ fewer: 0, lowered_at: 0, worked: 0, overloaded_at: null });
  signIns.noteSignIn('claude');
  expect(signIns.getSignIn('claude').signed_in_at).toBe(0);
  expect(signIns.answerStart('claude', null, NOW)).toBe('may_start');
});

it('an agent that started earlier never overrules a later one', () => {
  const { signIns } = stored({});
  signIns.noteStart(ID, 'codex');
  signIns.noteStart(SECOND, 'codex');
  signIns.noteShown(SECOND, 'codex', false);
  signIns.noteShown(ID, 'codex', true);
  expect(signIns.getSignIn('codex')).toEqual({ provider: 'codex', shown_by: 2, works: false, signed_in_at: 0 });
  signIns.noteShown(SECOND, 'codex', true);
  expect(signIns.getSignIn('codex').works).toBe(true);
});

it('an agent that goes on counts from its new start', () => {
  const { signIns } = stored({});
  signIns.noteStart(ID, 'codex');
  signIns.noteStart(SECOND, 'codex');
  signIns.noteShown(SECOND, 'codex', false);
  signIns.noteStart(ID, 'codex');
  signIns.noteShown(ID, 'codex', true);
  expect(signIns.getSignIn('codex')).toEqual({ provider: 'codex', shown_by: 3, works: true, signed_in_at: 0 });
});

it('an agent without a noted start counts as the oldest', () => {
  const { signIns } = stored({});
  signIns.noteShown(ID, 'codex', false);
  expect(signIns.getSignIn('codex')).toMatchObject({ shown_by: 0, works: false });
  signIns.noteStart(SECOND, 'codex');
  signIns.noteShown(SECOND, 'codex', true);
  signIns.noteShown(ID, 'codex', false);
  expect(signIns.getSignIn('codex')).toMatchObject({ shown_by: 1, works: true });
});

it('what an agent showed outlives its session, and providers are apart', () => {
  const { database, signIns } = signedOut();
  database.run(sql`DELETE FROM sessions WHERE id = ${ID}`);
  expect(signIns.getSignIn('codex').works).toBe(false);
  expect(database.all(sql`SELECT session_id FROM agent_starts`)).toEqual([]);
  expect(signIns.answerStart('claude', QUEUED, NOW)).toBe('may_start');
});

it('a mark counts once, and a sign in counts only for agents that started before it', () => {
  const { signIns } = signedOut();
  expect(signIns.answerStart('codex', ID, NOW)).toBe('needs_sign_in');
  signIns.noteMark('codex', 'first');
  signIns.noteMark('codex', 'first');
  expect(signIns.getSignIn('codex')).toMatchObject({ shown_by: 1, signed_in_at: 2 });
  expect(signIns.answerStart('codex', ID, NOW)).toBe('may_start');
  signIns.noteStart(ID, 'codex');
  signIns.noteShown(ID, 'codex', false);
  expect(signIns.answerStart('codex', ID, NOW)).toBe('needs_sign_in');
  signIns.noteMark('codex', 'second');
  expect(signIns.getSignIn('codex')).toMatchObject({ shown_by: 3, signed_in_at: 4 });
  signIns.noteSignIn('codex');
  expect(signIns.getSignIn('codex').signed_in_at).toBe(5);
  signIns.noteMark('claude', 'its first');
  expect(signIns.getSignIn('claude')).toMatchObject({ works: null, signed_in_at: 1 });
});

it('after a sign in one session tries, and the others wait until it shows something', () => {
  const { signIns } = signedOut({}, {});
  signIns.noteSignIn('codex');
  expect(signIns.answerStart('codex', null, NOW)).toBe('after_the_try');
  expect(signIns.noteHeldStart(SECOND, 'codex', NOW)).toBe('may_start');
  expect(signIns.answerStart('codex', SECOND, NOW)).toBe('may_start');
  expect(signIns.noteHeldStart(THIRD, 'codex', NOW)).toBe('after_the_try');
  signIns.noteShown(SECOND, 'codex', true);
  expect(signIns.answerStart('codex', THIRD, NOW)).toBe('may_start');
  expect(signIns.answerStart('codex', null, NOW)).toBe('may_start');
});

it('a start that is refused is not counted', () => {
  const { database, signIns } = signedOut({});
  expect(signIns.noteHeldStart(SECOND, 'codex', NOW)).toBe('needs_sign_in');
  expect(database.all(sql`SELECT session_id, number FROM agent_starts`)).toEqual([{ session_id: ID, number: 1 }]);
});

it.each<Partial<Session>>([{ state: 'completed' }, { state: 'failed' }, { state: 'cancelled' }, { state: 'completed', archived_at: NOW }])(
  'the next one tries when a try ended without showing anything: %j',
  (ended) => {
    const { database, signIns } = signedOut({}, {});
    signIns.noteSignIn('codex');
    expect(signIns.answerStart('codex', SECOND, NOW)).toBe('may_start');
    expect(signIns.answerStart('codex', THIRD, NOW)).toBe('after_the_try');
    const archived = ended.archived_at ?? null;
    database.run(sql`UPDATE sessions SET state = ${ended.state ?? null}, archived_at = ${archived} WHERE id = ${SECOND}`);
    expect(signIns.answerStart('codex', THIRD, NOW)).toBe('may_start');
  },
);

it('a try ends when the newest agent that showed something has worked, also if it is another one', () => {
  const { database, signIns } = signedOut({}, {});
  const tryOf = () => database.get(sql`SELECT try_session_id FROM provider_sign_ins`)?.try_session_id;
  signIns.noteSignIn('codex');
  signIns.noteHeldStart(SECOND, 'codex', NOW);
  signIns.noteStart(THIRD, 'codex');
  signIns.noteShown(THIRD, 'codex', false);
  expect(tryOf()).toBe(SECOND);
  signIns.noteShown(THIRD, 'codex', true);
  expect(tryOf()).toBeNull();
});

it('a try that works is over even when a newer agent was signed out', () => {
  const { database, signIns } = signedOut({}, {});
  signIns.noteSignIn('codex');
  signIns.noteHeldStart(SECOND, 'codex', NOW);
  signIns.noteStart(THIRD, 'codex');
  signIns.noteShown(THIRD, 'codex', false);
  signIns.noteShown(SECOND, 'codex', true);
  expect(signIns.getSignIn('codex').works).toBe(false);
  expect(database.get(sql`SELECT try_session_id FROM provider_sign_ins`)).toEqual({ try_session_id: null });
});

it('a queued run leaves the try to a session that is due to go on', () => {
  const answer = (fields: Partial<Session>, close?: 'cancel' | 'archive') => {
    const { database, signIns } = signedOut(fields);
    if (close !== undefined) new SqliteActionRepository(database).saveClosing(SECOND, close, NOW);
    signIns.noteSignIn('codex');
    return signIns.answerStart('codex', QUEUED, NOW);
  };
  expect(answer(paused(NOW))).toBe('after_the_try');
  expect(answer(paused(later(NOW, 1)))).toBe('may_start');
  expect(answer({ ...paused(NOW), provider: 'claude' })).toBe('may_start');
  expect(answer(paused(NOW), 'cancel')).toBe('may_start');
  expect(answer(paused(NOW), 'archive')).toBe('may_start');
  expect(answer(running)).toBe('may_start');
});

it('a session goes on even when another one is due too', () => {
  const { signIns } = signedOut(paused(NOW), paused(NOW));
  signIns.noteSignIn('codex');
  expect(signIns.answerStart('codex', THIRD, NOW)).toBe('may_start');
});

it('after an overload nothing starts for two minutes, and then fewer at once', () => {
  const { signIns } = stored(running, running, {});
  for (const id of [SECOND, THIRD]) signIns.noteStart(id, 'codex');
  signIns.noteOverload(ID, 'codex', NOW);
  expect(signIns.getPace('codex').overloaded_at).toBeNull();
  signIns.noteOverload(SECOND, 'codex', NOW);
  expect(signIns.getPace('codex')).toEqual({ fewer: 1, lowered_at: 2, worked: 0, overloaded_at: NOW });
  expect(signIns.answerStart('codex', FOURTH, later(NOW, PAUSE - 1))).toBe('after_an_overload');
  expect(signIns.answerStart('claude', FOURTH, NOW)).toBe('may_start');

  expect(signIns.answerStart('codex', FOURTH, AFTER_PAUSE)).toBe('after_an_overload');
  expect(signIns.answerStart('codex', THIRD, AFTER_PAUSE)).toBe('may_start');
  expect(signIns.answerStart('codex', null, AFTER_PAUSE)).toBe('after_an_overload');
  signIns.noteWork(SECOND, 'codex');
  expect(signIns.answerStart('codex', FOURTH, AFTER_PAUSE)).toBe('may_start');
});

it('a queued run waits after an overload for a session that is due to go on', () => {
  const answer = (resume_at: Time) => {
    const { signIns } = stored(paused(resume_at));
    signIns.noteStart(ID, 'codex');
    signIns.noteOverload(ID, 'codex', NOW);
    return signIns.answerStart('codex', QUEUED, AFTER_PAUSE);
  };
  expect(answer(AFTER_PAUSE)).toBe('after_an_overload');
  expect(answer(later(AFTER_PAUSE, 1))).toBe('may_start');
});

it('only agents of the provider that start or run without work take a place', () => {
  const start = (fields: Partial<Session>) => {
    const { signIns } = stored(fields, fields, {});
    signIns.noteStart(ID, 'codex');
    signIns.noteOverload(ID, 'codex', NOW);
    return signIns.answerStart('codex', FOURTH, AFTER_PAUSE);
  };
  expect(start(running)).toBe('after_an_overload');
  expect(start({ state: 'provisioning' })).toBe('after_an_overload');
  expect(start({ ...running, provider: 'claude' })).toBe('may_start');
  expect(start({ state: 'completed' })).toBe('may_start');
});

it('each later overload takes one more place but never the last, and an old agent takes none', () => {
  const { signIns } = stored({}, {}, {});
  for (const id of [ID, SECOND]) signIns.noteStart(id, 'codex');
  signIns.noteOverload(SECOND, 'codex', NOW);
  signIns.noteOverload(ID, 'codex', later(NOW, 1));
  expect(signIns.getPace('codex')).toMatchObject({ fewer: 1, lowered_at: 2, overloaded_at: later(NOW, 1) });
  for (const id of [THIRD, FOURTH]) {
    signIns.noteStart(id, 'codex');
    signIns.noteOverload(id, 'codex', NOW);
  }
  expect(signIns.getPace('codex')).toEqual({ fewer: 2, lowered_at: 4, worked: 0, overloaded_at: NOW });
});

it('two starts that work give one place back, and each start counts once', () => {
  const { signIns } = stored({}, {});
  signIns.noteStart(ID, 'codex');
  signIns.noteOverload(ID, 'codex', NOW);
  signIns.noteWork(ID, 'codex');
  for (const id of [SECOND, THIRD]) signIns.noteStart(id, 'codex');
  expect(signIns.getPace('codex')).toMatchObject({ fewer: 1, worked: 0 });
  signIns.noteWork(SECOND, 'codex');
  signIns.noteWork(SECOND, 'codex');
  expect(signIns.getPace('codex')).toMatchObject({ fewer: 1, worked: 1 });
  signIns.noteStart(SECOND, 'codex');
  signIns.noteWork(SECOND, 'codex');
  expect(signIns.getPace('codex')).toEqual({ fewer: 0, lowered_at: 1, worked: 0, overloaded_at: NOW });
  signIns.noteWork(idOf(9), 'codex');
  expect(signIns.getPace('codex').fewer).toBe(0);
});

it('a start and the answer that allowed it are saved together or not at all', () => {
  const { database, signIns } = signedOut({});
  signIns.noteSignIn('codex');
  database.runScript("CREATE TRIGGER full BEFORE INSERT ON agent_starts BEGIN SELECT RAISE(ABORT, 'full'); END");
  expect(() => signIns.noteHeldStart(SECOND, 'codex', NOW)).toThrow('full');
  expect(database.get(sql`SELECT counter, try_session_id FROM provider_sign_ins`)).toEqual({ counter: 2, try_session_id: null });
});
