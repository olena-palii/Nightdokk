import { expect, it } from 'vitest';
import { changeSession } from '../core/session.ts';
import { anEndedStep, type RecoveryWorld } from '../test/recoveryWorld.ts';

const AGENT = { running: true, started: true };

const fetchOnce = (own: RecoveryWorld): Promise<unknown> => own.fetches.fetchOnce(own.session.id);
const workAgain = (own: RecoveryWorld): Promise<unknown> => own.service.service.continueWork(own.session, 'again', () => undefined);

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
