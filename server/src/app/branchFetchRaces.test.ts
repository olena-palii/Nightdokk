import { expect, it, vi } from 'vitest';
import { changeSession } from '../core/session.ts';
import { anEndedStep, type RecoveryWorld } from '../test/recoveryWorld.ts';

const AGENT = { running: true, started: true };

const fetchOnce = (own: RecoveryWorld): Promise<unknown> => own.fetches.fetchOnce(own.session.id);
const workAgain = (own: RecoveryWorld): Promise<unknown> => own.service.service.continueWork(own.session, 'again', () => undefined);

const LATER = 'b'.repeat(40);

async function aFetchedStep(): Promise<RecoveryWorld> {
  const own = await aRecoveredStep();
  expect(await fetchOnce(own)).toMatchObject({ kind: 'fetched' });
  own.service.computer.fetches.length = 0;
  return own;
}

async function aRecoveredStep(): Promise<RecoveryWorld> {
  const own = await anEndedStep();
  await own.watch.look(own.node);
  return own;
}

it('a late fetch leaves an agent that works again alone', async () => {
  const own = await aRecoveredStep();
  await workAgain(own);
  const { calls } = own.podman;
  calls.length = 0;
  expect(await fetchOnce(own)).toBeNull();
  expect([calls, own.running]).toEqual([[], [own.session.container_id]]);
});

it.each(['look', 'fetch'])('an agent that starts again during the %s is not stopped, and no result is saved', async (moment) => {
  const own = await aRecoveredStep();
  const again = (): Promise<unknown> => {
    own.service.computer.onLook = () => Promise.resolve();
    own.answer();
    return workAgain(own);
  };
  if (moment === 'look') own.service.computer.onLook = again;
  own.podman.pause = async (label) => {
    if (label === moment) await again();
    return 'works';
  };
  expect(await fetchOnce(own)).toBeNull();
  expect([own.session.state, own.session.branch_fetch, own.running]).toEqual(['running', null, [own.session.container_id]]);
  expect(own.world.log.warning).not.toHaveBeenCalled();
  await own.service.reading.read('id', 'done');
  expect(await fetchOnce(own)).toMatchObject({ kind: 'fetched' });
});

it('a result of earlier work is not saved for work that came back and ended meanwhile', async () => {
  const own = await aRecoveredStep();
  own.podman.pause = (label) => {
    if (label === 'fetch') own.records.sessions.updateSession(changeSession(own.session, { container_id: 'c9' }));
    return Promise.resolve('works');
  };
  expect(await fetchOnce(own)).toBeNull();
  expect(own.session.branch_fetch).toBeNull();
});

it('a fetch that a run asks for waits for an archive that was saved before a restart', async () => {
  const own = await aRecoveredStep();
  const left = own.podman.add(own.session.id, AGENT);
  own.world.stops.acceptArchive(own.session.id);
  own.restart();
  await own.watch.look(own.node);
  expect(await fetchOnce(own)).toBeNull();
  expect([own.running, own.session.branch_fetch]).toEqual([[left], null]);
  await own.carryOutWaiting();
  expect(await fetchOnce(own)).toMatchObject({ kind: 'fetched' });
  expect(own.running).toEqual([]);
});

it('the network of a container that was lost is closed and reported before the fetch', async () => {
  const own = await aRecoveredStep();
  own.podman.add(own.session.id, AGENT);
  own.podman.blocked = { hosts: [{ host: 'example.com', count: 1 }], more_hosts: 0 };
  const reports = (): number => own.world.eventKinds().filter((kind) => kind === 'network_blocked').length;
  let reported = -1;
  own.podman.pause = (label) => {
    if (label === 'fetch') reported = reports();
    return Promise.resolve('works');
  };
  await own.fetches.fetchAll(own.node);
  await own.world.cleanup.stopUnneeded(own.node);
  expect([reported, reports(), own.running]).toEqual([1, 1, []]);
});

async function workAgainUntilTheServerStops(own: RecoveryWorld): Promise<void> {
  const started = Promise.withResolvers<undefined>();
  own.podman.pause = (label, arrives) => {
    if (!label.startsWith('start')) return Promise.resolve('works');
    arrives();
    started.resolve(undefined);
    return new Promise(() => undefined);
  };
  void workAgain(own);
  await started.promise;
  expect([own.session.state, own.running.length]).toEqual(['completed', 1]);
}

async function restart(own: RecoveryWorld): Promise<void> {
  own.restart();
  own.answer();
  await own.watch.look(own.node);
  expect([own.session.state, own.running]).toEqual(['completed', []]);
}

it('commits of an agent whose start was cut off by a restart are fetched, also if the run is cancelled then', async () => {
  const own = await aFetchedStep();
  await workAgainUntilTheServerStops(own);
  expect(own.session.branch_fetch).toBeNull();
  own.service.computer.head = LATER;
  await restart(own);
  await own.world.archive();
  await own.fetches.fetchAll(own.node);
  expect(own.session.branch_fetch).toMatchObject({ kind: 'fetched', head: LATER });
});

it('a refusal stays until the agent that rewrites the commits is saved, so its old answers are not sent', async () => {
  const own = await aFetchedStep();
  const branch_fetch = { kind: 'forbidden_mention', at: own.world.now, report: 'a name' } as const;
  own.records.sessions.updateSession(changeSession(own.session, { branch_fetch }));
  await workAgainUntilTheServerStops(own);
  await restart(own);
  await own.fetches.fetchAll(own.node);
  expect(own.session.branch_fetch).toEqual(branch_fetch);
  await workAgain(own);
  expect([own.session.state, own.session.branch_fetch, own.running.length]).toEqual(['running', null, 1]);
});

it('a container of a start that was cut off does not fail the fetch while it refuses to stop', async () => {
  const own = await aFetchedStep();
  await workAgainUntilTheServerStops(own);
  own.restart();
  own.refuse('stop');
  await own.watch.look(own.node);
  for (let round = 0; round < 3; round += 1) expect(await fetchOnce(own)).toBeNull();
  expect([own.session.branch_fetch, own.running.length]).toEqual([null, 1]);
  own.answer();
  expect(await fetchOnce(own)).toMatchObject({ kind: 'fetched' });
  expect(own.running).toEqual([]);
});

it('a container that was never started does not fail the fetch while it cannot be removed', async () => {
  const own = await aFetchedStep();
  own.records.sessions.updateSession(changeSession(own.session, { branch_fetch: null }));
  own.podman.add(own.session.id, { running: false, started: false });
  own.refuse('discard');
  for (let round = 0; round < 3; round += 1) expect(await fetchOnce(own)).toBeNull();
  own.answer();
  expect(await fetchOnce(own)).toMatchObject({ kind: 'fetched' });
});

it('commits of an agent whose start could not be saved are fetched without a restart', async () => {
  const own = await aFetchedStep();
  const refused = own.service.service.continueWork(own.session, 'again', () => {
    own.service.computer.head = LATER;
    throw new Error('database is locked');
  });
  await expect(refused).rejects.toThrow('database is locked');
  expect([own.session.state, own.session.branch_fetch, own.running]).toEqual(['completed', null, []]);
  expect(await fetchOnce(own)).toMatchObject({ kind: 'fetched', head: LATER });
});

it('no agent starts while the old fetch cannot be forgotten', async () => {
  const own = await aFetchedStep();
  const before = own.session;
  vi.spyOn(own.records.sessions, 'updateSession').mockImplementationOnce(() => {
    throw new Error('database is locked');
  });
  own.podman.calls.length = 0;
  await expect(workAgain(own)).rejects.toThrow('database is locked');
  expect([own.session, own.podman.calls]).toEqual([before, ['list']]);
});
