import { expect, it, vi } from 'vitest';
import { ExecutorFailedError, NodeUnavailableError, StoppingError } from '../core/errors.ts';
import { SqliteNodeRepository } from '../database/catalog.ts';
import { aRecovery, type RecoveryWorld } from '../test/recoveryWorld.ts';
import { idOf } from '../test/samples.ts';

const look = (own: RecoveryWorld): Promise<void> => own.watch.look(own.node);
const nodeOf = (own: RecoveryWorld) => new SqliteNodeRepository(own.world.database).listNodes()[0];
const stateOf = (own: RecoveryWorld): [boolean, boolean] => [own.watch.isRecovered(own.node), own.watch.isDown(own.node)];

it('a node is down and closed until its sessions are recovered', async () => {
  const own = aRecovery('running');
  expect(stateOf(own)).toEqual([false, true]);
  await expect(own.watch.requireAvailable(own.node)).rejects.toThrow(NodeUnavailableError);
  own.podman.pause = (label) => {
    expect([label, ...stateOf(own)]).toEqual([label, false, true]);
    return Promise.resolve('works');
  };
  await look(own);
  expect(own.podman.calls).not.toEqual([]);
  expect(stateOf(own)).toEqual([true, false]);
  await expect(own.watch.requireAvailable(own.node)).resolves.toBeUndefined();
});

it('the sessions wait for Podman, which is written down once, and are recovered when it answers', async () => {
  const own = aRecovery('provisioning');
  own.podman.isAvailable = false;
  for (let time = 0; time < 3; time += 1) await look(own);
  expect(stateOf(own)).toEqual([false, true]);
  expect(own.session.state).toBe('provisioning');
  expect(nodeOf(own)).toMatchObject({ status: 'offline', last_heartbeat_at: own.world.now });
  expect(own.world.log.warning).toHaveBeenCalledTimes(1);
  expect(own.world.log.error).not.toHaveBeenCalled();
  own.podman.isAvailable = true;
  await look(own);
  expect(stateOf(own)).toEqual([true, false]);
  expect(own.session.state).toBe('failed');
});

it('a recovery that fails is tried again, and the node stays closed although it answers', async () => {
  const own = aRecovery('running');
  own.refuse('list');
  await look(own);
  expect(stateOf(own)).toEqual([false, true]);
  await expect(own.watch.requireAvailable(own.node)).rejects.toThrow(NodeUnavailableError);
  expect(nodeOf(own)?.status).toBe('online');
  expect(own.world.log.error).toHaveBeenCalledWith('The sessions could not be recovered', expect.any(ExecutorFailedError));
  own.answer();
  await look(own);
  expect(stateOf(own)).toEqual([true, false]);
});

it('a stop during the recovery leaves the node closed and is logged', async () => {
  const own = aRecovery('waiting_input');
  own.podman.add(own.session.id, { running: true, started: true });
  own.world.starts.stop(1);
  await look(own);
  expect(own.world.log.error).toHaveBeenCalledWith('The sessions could not be recovered', expect.any(StoppingError));
  expect(own.watch.isRecovered(own.node)).toBe(false);
});

it('the heartbeat asks again before it says that the node is offline', async () => {
  const own = aRecovery('running');
  await look(own);
  const answers = [false, true];
  own.podman.isThere = () => answers.shift() ?? false;
  await look(own);
  expect([nodeOf(own)?.status, ...stateOf(own)]).toEqual(['online', true, true]);
});

it('a node is recovered once, and each look saves whether it answers', async () => {
  const own = aRecovery('running');
  const recover = vi.spyOn(own.recovery, 'recover');
  const seen: unknown[] = [];
  for (const answers of [true, false, true]) {
    own.podman.isAvailable = answers;
    await look(own);
    seen.push([nodeOf(own)?.status, ...stateOf(own)]);
  }
  expect(seen).toEqual([
    ['online', true, false],
    ['offline', true, true],
    ['online', true, false],
  ]);
  expect(recover).toHaveBeenCalledTimes(1);
});

it('one node that does not answer leaves the other open', async () => {
  const own = aRecovery('running');
  await look(own);
  expect([own.watch.isRecovered(idOf(77)), own.watch.isDown(idOf(77))]).toEqual([false, true]);
  expect(stateOf(own)).toEqual([true, false]);
  expect(own.watch.runsAtOnce()).toBe(3);
});
