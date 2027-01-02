import { setImmediate } from 'node:timers/promises';
import { expect, it, vi } from 'vitest';
import { NodeUnavailableError, NotFoundError } from '../core/errors.ts';
import type { Session } from '../core/session.ts';
import { isSignedOut, mayTry } from '../core/signIns.ts';
import type { SignIn } from '../core/starts.ts';
import { sql } from '../database/sql.ts';
import { catalogRoutes } from '../api/catalog.ts';
import { LimitWorld, MINUTE, SECOND } from '../test/limitWorld.ts';

class Agents extends LimitWorld {
  #number = 2;

  async startNext(): Promise<Session> {
    this.#number += 1;
    return this.start(this.another(this.#number));
  }

  async shows(agent: Session, ...lines: string[]): Promise<SignIn> {
    await this.reads(agent, 'id', ...lines);
    return this.known;
  }

  get known(): SignIn {
    return this.inner.reading.records.signIns.getSignIn('codex');
  }

  get mayTry(): boolean {
    return mayTry(this.known);
  }

  get repository() {
    return this.inner.reading.records.signIns;
  }

  tick(milliseconds = 0): Promise<void> {
    this.pass(milliseconds);
    return this.scheduler.tick();
  }
}

it.each([
  ['progress', 'signed out', false],
  ['signed out', 'done', true],
] as const)('an agent that started earlier never overrules a later one: %s, %s', async (earlier, latest, works) => {
  const agents = new Agents();
  const first = await agents.startNext();
  const second = await agents.startNext();
  expect((await agents.shows(second, latest)).works).toBe(works);
  expect((await agents.shows(first, earlier)).works).toBe(works);
});

it('an agent that goes on counts from its new start', async () => {
  const agents = new Agents();
  const first = await agents.startNext();
  const second = await agents.startNext();
  expect((await agents.shows(first, 'wait')).works).toBe(true);
  await agents.shows(second, 'signed out');
  await agents.inner.service.reply(first.id, agents.stored(first).question_id ?? 0, 'Go on');
  expect((await agents.shows(first, 'done')).works).toBe(true);
});

it('what an agent showed outlives its session', async () => {
  const agents = new Agents();
  const agent = await agents.startNext();
  await agents.shows(agent, 'signed out');
  const { database } = agents.inner.world;
  database.run(sql`DELETE FROM events`);
  database.run(sql`DELETE FROM session_actions`);
  database.run(sql`DELETE FROM sessions WHERE id = ${agent.id}`);
  expect(isSignedOut(agents.known)).toBe(true);
});

it('a sign in counts once and only for agents that started before it', async () => {
  const agents = new Agents();
  const before = await agents.startNext();
  agents.marks.set('codex', 'first');
  await agents.tick();
  expect(mayTry(await agents.shows(before, 'signed out'))).toBe(true);

  const after = await agents.startNext();
  await agents.tick();
  agents.restart();
  await agents.tick();
  expect(mayTry(await agents.shows(after, 'signed out'))).toBe(false);

  agents.marks.set('codex', 'second');
  await agents.tick();
  expect(agents.mayTry).toBe(true);
  expect(isSignedOut(agents.known)).toBe(true);
});

it('a sign in that is read late does not count for a later agent', async () => {
  const agents = new Agents();
  await agents.shows(await agents.startNext(), 'progress');
  agents.marks.set('codex', 'before the next agent');
  await agents.shows(await agents.startNext(), 'signed out');
  await agents.tick();
  expect(agents.mayTry).toBe(false);
});

it('a mark written while Nightdokk did not run counts after the start', async () => {
  const agents = new Agents();
  await agents.shows(await agents.startNext(), 'signed out');
  agents.marks.set('codex', 'while it was off');
  agents.restart();
  await agents.tick();
  const { signed_in_at } = agents.known;
  expect(agents.mayTry).toBe(true);
  agents.restart();
  await agents.tick();
  expect(agents.known.signed_in_at).toBe(signed_in_at);
});

it('a mark that cannot be read or saved is tried again', async () => {
  const agents = new Agents();
  await agents.shows(await agents.startNext(), 'signed out');
  agents.markError = new Error('It is a folder');
  await agents.tick();
  await agents.tick();
  expect(agents.errors.filter((text) => text === 'The mark of a sign-in to codex is tried again')).toHaveLength(1);
  agents.markError = null;
  await agents.tick();
  agents.markError = new Error('It is a folder again');
  await agents.tick();
  expect(agents.errors.filter((text) => text === 'The mark of a sign-in to codex is tried again')).toHaveLength(2);
  agents.markError = null;

  agents.marks.set('codex', 'new');
  vi.spyOn(agents.repository, 'noteMark').mockImplementationOnce(() => {
    throw new Error('disk full');
  });
  await agents.tick();
  expect(agents.errors).toContain('The mark of a sign-in to codex could not be saved');
  expect(agents.mayTry).toBe(false);
  await agents.tick();
  expect(agents.mayTry).toBe(true);
});

it('a node that is away is no error of a mark', async () => {
  const agents = new Agents();
  agents.markError = new NodeUnavailableError();
  await agents.tick();
  expect(agents.errors).toEqual([]);
});

it('a mark that fails for one provider is still read for the next', async () => {
  const agents = new Agents();
  await agents.shows(await agents.startNext(), 'signed out');
  agents.marks.set('codex', 'new').set('claude', 'new');
  vi.spyOn(agents.repository, 'noteMark').mockImplementationOnce(() => {
    throw new Error('disk full');
  });
  await agents.tick();
  expect(agents.repository.getSignIn('claude').signed_in_at).toBe(1);
});

it('an empty mark is no sign in', async () => {
  const agents = new Agents();
  await agents.shows(await agents.startNext(), 'signed out');
  agents.marks.set('codex', '');
  await agents.tick();
  expect(agents.mayTry).toBe(false);
});

it('an older mark that is read slowly does not count after a newer one', async () => {
  const agents = new Agents();
  const agent = await agents.startNext();
  await agents.shows(agent, 'signed out');
  const noteMark = vi.spyOn(agents.repository, 'noteMark');
  agents.marks.set('codex', 'old');
  agents.duringMark = async () => {
    agents.duringMark = () => undefined;
    agents.marks.set('codex', 'new');
    await setImmediate();
  };
  await Promise.all([agents.signIns.readMark(agent), agents.signIns.readMark(agent)]);
  expect(noteMark.mock.calls).toEqual([
    ['codex', 'old'],
    ['codex', 'new'],
  ]);
});

it('a mark that is saved already is not saved again', async () => {
  const agents = new Agents();
  agents.marks.set('codex', 'new');
  const noteMark = vi.spyOn(agents.repository, 'noteMark');
  await agents.tick();
  await agents.startNext();
  await agents.tick();
  expect(noteMark).toHaveBeenCalledTimes(1);
});

const askedApi = (agents: Agents) => catalogRoutes({ signIns: agents.signIns } as unknown as Parameters<typeof catalogRoutes>[0]);

it('the api names every provider and whether it is signed in', async () => {
  const agents = new Agents();
  const unknown = { provider: 'claude', works: null, may_try: true };
  await agents.shows(await agents.startNext(), 'signed out');
  const ask = async (): Promise<unknown> => (await askedApi(agents).request('/api/sign-ins')).json();
  expect(await ask()).toEqual([unknown, { provider: 'codex', works: false, may_try: false }]);
  agents.marks.set('codex', 'new');
  await agents.tick();
  expect(await ask()).toEqual([unknown, { provider: 'codex', works: false, may_try: true }]);
});

it('try again counts as a sign in and the same mark does not count after it', async () => {
  const agents = new Agents();
  agents.marks.set('codex', 'old');
  await agents.shows(await agents.startNext(), 'signed out');
  expect(mayTry(agents.signIns.tryAgain('codex'))).toBe(true);
  expect(() => agents.signIns.tryAgain('other')).toThrow(new NotFoundError('Nightdokk has no provider other'));
  await agents.shows(await agents.startNext(), 'signed out');
  agents.restart();
  await agents.tick();
  expect(agents.mayTry).toBe(false);
});

it('try again during a running try counts for the next one', async () => {
  const agents = new Agents();
  await agents.shows(await agents.startNext(), 'signed out');
  agents.signIns.tryAgain('codex');
  const running = await agents.startNext();
  agents.signIns.tryAgain('codex');
  await agents.shows(running, 'signed out');
  expect(agents.mayTry).toBe(true);
});

it('no agent starts before an earlier sign in is saved', async () => {
  const agents = new Agents();
  agents.marks.set('codex', 'earlier');
  vi.spyOn(agents.repository, 'noteMark').mockImplementation(() => {
    throw new Error('disk full');
  });
  await expect(agents.startNext()).rejects.toThrow('disk full');
  expect(agents.launched).toBe(0);
});

it('a pause is over only for the session that may go on, and the others say why', async () => {
  const agents = new Agents();
  const first = await agents.startNext();
  const second = await agents.startNext();
  await agents.shows(first, 'signed out');
  await agents.shows(second, 'signed out');
  await agents.tick(SECOND);
  expect(agents.stored(first).recovery.problem).toEqual({ kind: 'signed_out', error: 'Failed to authenticate' });
  agents.signIns.tryAgain('codex');
  await agents.tick(SECOND);
  expect([agents.stateOf(first), agents.stateOf(second)].sort()).toEqual(['paused_limit', 'running']);
});

it('an agent that a person starts never waits for a sign in or an overload', async () => {
  const agents = new Agents();
  await agents.shows(await agents.startNext(), 'signed out');
  expect((await agents.startNext()).state).toBe('running');
  await agents.shows(await agents.startNext(), 'overloaded');
  await agents.tick(MINUTE);
  expect((await agents.startNext()).state).toBe('running');
});

it('nothing is known of a provider without an agent', () => {
  const agents = new Agents();
  const [claude] = agents.signIns.listSignIns();
  expect(claude).toMatchObject({ provider: 'claude', works: null });
  expect(mayTry(agents.repository.getSignIn('claude'))).toBe(true);
});
