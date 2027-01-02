import { expect, it, vi } from 'vitest';
import { VcsError } from '../core/errors.ts';
import { changeSession } from '../core/session.ts';
import { aRecovery, anEndedStep, type RecoveryWorld } from '../test/recoveryWorld.ts';
import { idOf } from '../test/samples.ts';

const AGENT = { running: true, started: true };
const HEAD = 'a'.repeat(40);
const LATER_HEAD = 'b'.repeat(40);
const MENTION = { where: 'commit 1', text: 'For Acme Rocket', path: null };
const SECRET = { rule: 'token', where: 'file.py' };

const tick = (own: RecoveryWorld): Promise<void> => own.fetches.tick(own.node);
const fetchOf = (own: RecoveryWorld) => own.session.branch_fetch;
const kindOf = (own: RecoveryWorld): string | undefined => fetchOf(own)?.kind;

async function anEnded(state: 'completed' | 'failed' = 'completed'): Promise<RecoveryWorld> {
  const own = aRecovery('running');
  await own.world.report(state);
  return own;
}

it.each(['completed', 'failed', 'cancelled', 'archived', 'container lost'])(
  'the branch of a session that is %s is fetched once',
  async (end) => {
    const own = aRecovery(end === 'archived' ? 'waiting_input' : 'running');
    await tick(own);
    expect([fetchOf(own), own.service.computer.fetches]).toEqual([null, []]);
    if (end === 'completed' || end === 'failed') await own.world.report(end);
    if (end === 'cancelled') await own.world.cancel();
    if (end === 'archived') await own.world.archive();
    if (end === 'container lost') {
      own.podman.all.clear();
      await own.recover();
    }
    await tick(own);
    await tick(own);
    expect(fetchOf(own)).toEqual({ kind: 'fetched', at: own.world.now, head: HEAD });
    const { branch_name, project_id } = own.session;
    expect(own.service.computer.fetches).toEqual([
      {
        project: { id: project_id, folder: 'owner' },
        workspace: { kind: 'session', id: branch_name.slice('nightdokk/'.length) },
        branch: branch_name,
        checked: null,
      },
    ]);
    expect(own.running).toEqual([]);
  },
);

it('every agent of the session has stopped before its branch is read', async () => {
  const own = await anEndedStep();
  own.phrases = ['acme'];
  own.restart();
  own.podman.add(own.session.id, AGENT);
  const seen: string[] = [];
  own.podman.pause = (label) => {
    if (['look at the branch', 'search', 'fetch'].includes(label)) {
      seen.push(label);
      expect(own.running).toEqual([]);
    }
    return Promise.resolve('works');
  };
  await tick(own);
  expect(seen).toEqual(['look at the branch', 'search', 'fetch']);
  expect(own.service.computer.fetches[0]?.checked).toBe(HEAD);
});

it('a session without a workspace is settled at once', async () => {
  const own = await anEnded();
  own.service.computer.workspaces.clear();
  await tick(own);
  expect(fetchOf(own)).toEqual({ kind: 'no_workspace', at: own.world.now, head: null });
  expect(own.records.sessions.listUnfetchedSessions().map(({ id }) => id)).not.toContain(own.session.id);
});

it('a session of its own is not searched for secrets and does not wait for the search', async () => {
  const own = await anEnded();
  own.service.computer.isSearchReady = false;
  await tick(own);
  expect([kindOf(own), own.service.computer.searches]).toEqual(['fetched', 0]);
});

it('the work of a run waits for the search, which is written down once', async () => {
  const own = await anEndedStep();
  own.service.computer.isSearchReady = false;
  for (let time = 0; time < 3; time += 1) await tick(own);
  expect([fetchOf(own), own.service.computer.fetches]).toEqual([null, []]);
  expect(own.world.log.warning).toHaveBeenCalledTimes(1);
  own.service.computer.isSearchReady = true;
  await tick(own);
  expect([kindOf(own), own.service.computer.searches]).toEqual(['fetched', 1]);
});

it('a forbidden phrase and a secret keep the branch out of the project, and both are named', async () => {
  const own = await anEndedStep();
  own.phrases = ['acme rocket'];
  own.restart();
  own.service.computer.texts = [MENTION, MENTION];
  own.service.computer.secrets = [SECRET];
  await tick(own);
  expect(own.service.computer.fetches).toEqual([]);
  const refused = fetchOf(own);
  expect(refused?.kind).toBe('forbidden_mention');
  const report = refused !== null && 'report' in refused ? refused.report : '';
  expect(report.startsWith('Forbidden mention of "acme rocket" in commit 1\n\nLeave it out.\n\nA secret (token) in file.py\n')).toBe(true);
});

it('at most twenty phrases are named', async () => {
  const own = await anEnded();
  own.phrases = ['acme'];
  own.service.computer.texts = Array.from({ length: 30 }, (_, number) => ({ where: `commit ${String(number)}`, text: 'acme', path: null }));
  own.restart();
  await tick(own);
  const refused = fetchOf(own);
  expect(refused !== null && 'report' in refused ? refused.report.match(/Forbidden mention/g) : []).toHaveLength(20);
});

it.each(['look at the branch', 'search'])('a commit made after the %s is checked before it reaches the project', async (step) => {
  const own = await anEndedStep();
  const { computer } = own.service;
  own.phrases = ['acme'];
  own.restart();
  let isLate = false;
  own.podman.pause = (label) => {
    if (isLate) computer.head = LATER_HEAD;
    isLate = label === step;
    return Promise.resolve('works');
  };
  await tick(own);
  expect([fetchOf(own), computer.fetches]).toEqual([null, []]);
  own.answer();
  await tick(own);
  expect(fetchOf(own)).toMatchObject({ kind: 'fetched', head: LATER_HEAD });
});

it('a fetch that fails is saved with its reason, and can be tried again', async () => {
  const own = await anEnded();
  own.podman.pause = (label) => (label === 'fetch' ? Promise.reject(new VcsError('no such repository')) : Promise.resolve('works'));
  await tick(own);
  expect(fetchOf(own)).toEqual({ kind: 'failed', at: own.world.now, error: 'no such repository' });
  expect(own.service.computer.workspaces.size).toBe(1);
  own.answer();
  await tick(own);
  expect(await own.fetches.fetchOnce(own.session.id)).toMatchObject({ kind: 'failed' });
  expect(await own.fetches.fetchAgain(own.session.id)).toMatchObject({ kind: 'fetched' });
  expect(kindOf(own)).toBe('fetched');
});

it.each([
  ['a file that cannot be read', Object.assign(new Error('EACCES'), { syscall: 'open' }), 'failed'],
  ['a mistake in the code', new TypeError('oops'), undefined],
])('%s while the phrases are read', async (_, error, kind) => {
  const own = await anEnded();
  vi.spyOn(own, 'readPhrases').mockRejectedValue(error);
  await tick(own).catch((thrown: unknown) => expect(thrown).toBe(error));
  expect(kindOf(own)).toBe(kind);
  expect(own.service.computer.fetches).toEqual([]);
});

it('a fetch waits for Podman, which is written down once', async () => {
  const own = await anEnded();
  own.podman.isAvailable = false;
  for (let time = 0; time < 3; time += 1) await tick(own);
  expect([fetchOf(own), own.world.log.warning.mock.calls.length]).toEqual([null, 1]);
  own.podman.isAvailable = true;
  await tick(own);
  expect(kindOf(own)).toBe('fetched');
});

it.each(['look at the branch', 'fetch'])('a fetch whose %s is cut off waits and does not fail', async (step) => {
  const own = await anEndedStep();
  own.phrases = ['acme'];
  own.restart();
  own.podman.pause = (label) => Promise.resolve(label === step ? 'cut off' : 'works');
  await tick(own);
  expect(fetchOf(own)).toBeNull();
  own.answer();
  await tick(own);
  expect(kindOf(own)).toBe('fetched');
});

it.each([
  [2, 'fetched'],
  [4, 'failed'],
])('a container that refuses to stop %i times is tried in two rounds: %s', async (refusals, kind) => {
  const own = await anEnded();
  own.podman.add(own.session.id, AGENT);
  let left = refusals;
  own.podman.pause = (label) => Promise.resolve(label.startsWith('stop') && left-- > 0 ? 'refused' : 'works');
  await tick(own);
  expect(fetchOf(own)).toBeNull();
  await tick(own);
  expect(kindOf(own)).toBe(kind);
  if (kind === 'failed') expect(fetchOf(own)).toMatchObject({ error: expect.stringContaining('The container did not stop') as string });
  expect(own.service.computer.fetches).toHaveLength(kind === 'failed' ? 0 : 1);
});

it.each([false, true])('an archive that waits never makes the fetch fail, after a restart: %s', async (isRestarted) => {
  const own = await anEnded();
  own.podman.add(own.session.id, AGENT);
  own.refuse('stop');
  own.service.service.archive(own.session.id);
  await own.service.runJobs();
  if (isRestarted) own.restart();
  for (let time = 0; time < 3; time += 1) {
    await tick(own);
    expect(await own.fetches.fetchOnce(own.session.id)).toBeNull();
  }
  expect([own.session.archiving, fetchOf(own)]).toEqual([true, null]);
  own.answer();
  await own.carryOutWaiting();
  await tick(own);
  expect([own.session.archiving, kindOf(own)]).toEqual([false, 'fetched']);
});

it('a late fetch leaves an agent that works again alone', async () => {
  const own = await anEndedStep();
  await own.service.service.continueWork(own.session, 'again', () => undefined);
  const { calls } = own.podman;
  calls.length = 0;
  expect(await own.fetches.fetchOnce(own.session.id)).toBeNull();
  expect([calls, own.running]).toEqual([[], [own.session.container_id]]);
});

it.each(['look', 'fetch'])('an agent that starts again during the %s is not stopped, and no result is saved', async (moment) => {
  const own = await anEndedStep();
  const again = (): Promise<unknown> => own.service.service.continueWork(own.session, 'again', () => undefined);
  if (moment === 'look') own.service.computer.onLook = again;
  own.podman.pause = async (label) => {
    if (label === moment) {
      own.answer();
      await again();
    }
    return 'works';
  };
  const fetched = await own.fetches.fetchOnce(own.session.id);
  expect(fetched).toBeNull();
  expect([own.session.state, fetchOf(own), own.running]).toEqual(['running', null, [own.session.container_id]]);
});

it('two fetches of one session do the work once', async () => {
  const own = await anEnded();
  const both = await Promise.all([own.fetches.fetchOnce(own.session.id), own.fetches.fetchOnce(own.session.id), tick(own)]);
  expect(both[0]).toEqual(both[1]);
  expect(own.service.computer.fetches).toHaveLength(1);
});

it('only the sessions of the node are fetched', async () => {
  const own = await anEnded();
  await own.fetches.tick(idOf(77));
  expect(fetchOf(own)).toBeNull();
});

it('a result of earlier work is not saved for work that came back and ended meanwhile', async () => {
  const own = await anEndedStep();
  own.podman.pause = (label) => {
    if (label === 'fetch') own.records.sessions.updateSession(changeSession(own.session, { container_id: 'c9' }));
    return Promise.resolve('works');
  };
  await tick(own);
  expect(fetchOf(own)).toBeNull();
});

it('Podman answering again right after the check does not fail the fetch', async () => {
  const own = await anEnded();
  const answers = [false];
  own.podman.isThere = () => answers.shift() ?? true;
  await tick(own);
  expect(fetchOf(own)).toBeNull();
  await tick(own);
  expect(kindOf(own)).toBe('fetched');
});

it('the network of a container that was lost is closed and reported before the fetch', async () => {
  const own = await anEnded();
  own.podman.add(own.session.id, AGENT);
  own.podman.blocked = { hosts: [{ host: 'example.com', count: 1 }], more_hosts: 0 };
  await tick(own);
  await own.world.cleanup.stopUnneeded(own.node);
  expect(kindOf(own)).toBe('fetched');
  expect(own.world.eventKinds().filter((kind) => kind === 'network_blocked')).toHaveLength(1);
});
