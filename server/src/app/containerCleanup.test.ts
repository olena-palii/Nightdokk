import { expect, it, vi } from 'vitest';
import { DiskFullError, StoppingError } from '../core/errors.ts';
import { inNewContext } from '../core/lock.ts';
import { later } from '../core/time.ts';
import { aRecovery, type RecoveryWorld } from '../test/recoveryWorld.ts';
import { idOf } from '../test/samples.ts';

const SECOND = 1000;
const AGENT = { running: true, started: true };
const ENDED = { running: false, started: true, network_open: false, exit_code: 0 };
const BLOCKED = { hosts: [{ host: 'example.com', count: 1 }], more_hosts: 0 };
const CHECK = idOf(900);

const stopUnneeded = (own: RecoveryWorld): Promise<void> => own.world.cleanup.stopUnneeded(own.node);
const removeFinished = (own: RecoveryWorld): Promise<void> => own.world.cleanup.removeFinished(own.node);
const pass = (own: RecoveryWorld, seconds: number): void => void (own.world.now = later(own.world.now, seconds * SECOND));
const callsOf = (own: RecoveryWorld, ...names: string[]): string[] =>
  own.podman.calls.filter((call) => names.some((name) => call.startsWith(name)));
const reportsOf = (own: RecoveryWorld): number => own.world.eventKinds().filter((kind) => kind === 'network_blocked').length;

it('stops every agent that its session does not need, and leaves the one it follows', async () => {
  const own = aRecovery('running');
  const lost = own.podman.add(own.session.id, AGENT);
  const unstarted = own.podman.add(own.session.id);
  await stopUnneeded(own);
  expect(own.running).toEqual(['c1']);
  expect(callsOf(own, 'stop', 'release', 'discard')).toEqual([`stop ${lost}`, `release ${lost}`, `discard ${unstarted}`]);
  await stopUnneeded(own);
  expect(callsOf(own, 'stop', 'discard')).toHaveLength(2);
});

it('a session that no longer works needs no container, not even the one it followed', async () => {
  const own = aRecovery('waiting_input');
  own.podman.set('c1', AGENT);
  await stopUnneeded(own);
  expect(own.running).toEqual([]);
});

it('closes the network of an ended container, and reports the refused hosts once', async () => {
  const own = aRecovery('waiting_input');
  const left = own.podman.add(own.session.id, { ...ENDED, network_open: true });
  own.podman.blocked = BLOCKED;
  await stopUnneeded(own);
  await stopUnneeded(own);
  expect(callsOf(own, 'release')).toEqual([`release ${left}`]);
  expect(reportsOf(own)).toBe(1);
  await removeFinished(own);
  expect(callsOf(own, 'remove')).toEqual(['remove c1', `remove ${left}`]);
  expect(reportsOf(own)).toBe(2);
});

it('the wait between tries grows to five minutes, and starts again after a success', async () => {
  const own = aRecovery('waiting_input');
  own.podman.add(own.session.id, AGENT);
  const tries: number[] = [];
  own.podman.pause = (label) => {
    if (!label.startsWith('stop')) return Promise.resolve('works');
    tries.push(seconds);
    return Promise.resolve('refused');
  };
  let seconds = 0;
  for (; seconds < 750; seconds += 1) {
    await stopUnneeded(own);
    pass(own, 1);
  }
  expect(tries).toEqual([0, 10, 40, 100, 400, 700]);
  const waits = ['0:00:10', '0:00:30', '0:01:00', '0:05:00', '0:05:00', '0:05:00'];
  expect(own.world.log.error.mock.calls.map(([text]) => String(text))).toEqual(
    waits.map((wait) => `A container of ${own.session.id} is not removed yet, next try in ${wait}`),
  );
  expect(own.world.cleanup.hasStopped(own.node, own.session.id)).toBe(false);
  own.answer();
  pass(own, 300);
  await stopUnneeded(own);
  expect(own.world.cleanup.hasStopped(own.node, own.session.id)).toBe(true);
  own.podman.add(own.session.id, AGENT);
  await stopUnneeded(own);
  expect(own.running).toEqual([]);
});

it('one container that does not stop holds back neither its sister nor another owner', async () => {
  const own = aRecovery('waiting_input');
  const stuck = own.podman.add(own.session.id, AGENT);
  const sister = own.podman.add(own.session.id, AGENT);
  const unknown = own.podman.add(CHECK, AGENT);
  own.refuse(`stop ${stuck}`);
  await stopUnneeded(own);
  expect(own.running).toEqual([stuck]);
  expect(own.podman.all.get(sister)?.running).toBe(false);
  expect(own.podman.all.has(unknown)).toBe(false);
  expect(own.podman.networksRemoved).toBe(1);
});

it.each([
  ['not started', {}],
  ['running', AGENT],
  ['ended', ENDED],
])('a container without a session that is %s is discarded, unless its owner is at work', async (_, fields) => {
  const own = aRecovery('running');
  const check = own.podman.add(CHECK, fields);
  await own.world.inUse.using(CHECK, async () => {
    await stopUnneeded(own);
    await removeFinished(own);
    expect(own.podman.all.has(check)).toBe(true);
  });
  await stopUnneeded(own);
  expect(callsOf(own, 'discard', 'stop', 'remove')).toEqual([`discard ${check}`]);
});

it.each([
  ['runs', AGENT],
  ['has ended', ENDED],
])('a refused discard of a container without a session that %s is tried again after 10 seconds', async (_, fields) => {
  const own = aRecovery('running');
  const check = own.podman.add(CHECK, fields);
  own.refuse('discard');
  await own.recoverAfterARestart();
  own.answer();
  pass(own, 9);
  await stopUnneeded(own);
  expect(own.podman.all.has(check)).toBe(true);
  pass(own, 1);
  await stopUnneeded(own);
  expect(own.podman.all.has(check)).toBe(false);
  expect(callsOf(own, 'stop')).toEqual([]);
});

it('a container that was neither saved nor stopped does not stay', async () => {
  const own = aRecovery('provisioning');
  const { launches, log } = own.world;
  const update = vi.spyOn(own.records.sessions, 'updateSession').mockImplementation(() => {
    throw new Error('database is locked');
  });
  own.refuse('stop');
  await expect(own.world.launch()).rejects.toThrow();
  await expect(launches.failStart(own.session.id, 'cannot be saved')).rejects.toThrow();
  expect([own.session.state, own.running]).toEqual(['provisioning', ['c1']]);
  update.mockRestore();
  own.answer();
  await launches.failedStarts.saveAgain();
  pass(own, 10);
  await stopUnneeded(own);
  expect([own.session.state, own.running]).toEqual(['failed', []]);
  expect(log.error).toHaveBeenCalled();
});

it('a check that begins while the containers are listed is left alone', async () => {
  const own = aRecovery('running');
  const gate = Promise.withResolvers<undefined>();
  let check: Promise<unknown> = Promise.resolve();
  own.podman.pause = (label) => {
    if (label === 'list') {
      check = own.world.inUse.using(CHECK, () => gate.promise);
      own.podman.add(CHECK, AGENT);
      own.answer();
    }
    return Promise.resolve('works');
  };
  await stopUnneeded(own);
  expect(own.podman.running(CHECK)).toHaveLength(1);
  gate.resolve(undefined);
  await check;
});

it('an owner whose work fails is no longer in use', async () => {
  const { inUse } = aRecovery('running').world;
  await expect(inUse.using(CHECK, () => Promise.reject(new DiskFullError('full')))).rejects.toThrow('full');
  expect(inUse.has(CHECK)).toBe(false);
});

it('abandoned networks are looked for again after a failure, which belongs to no session', async () => {
  const own = aRecovery('running');
  own.podman.networksProblem = new DiskFullError('no');
  await stopUnneeded(own);
  await stopUnneeded(own);
  expect(own.podman.networksRemoved).toBe(1);
  expect(own.world.cleanup.hasStopped(own.node, own.session.id)).toBe(true);
  own.podman.networksProblem = null;
  pass(own, 10);
  await stopUnneeded(own);
  await stopUnneeded(own);
  expect(own.podman.networksRemoved).toBe(3);
});

it('no cleanup begins once Nightdokk is stopping', async () => {
  const own = aRecovery('waiting_input');
  own.podman.add(own.session.id, AGENT);
  own.world.starts.stop(1);
  await expect(stopUnneeded(own)).rejects.toThrow(StoppingError);
  await expect(removeFinished(own)).rejects.toThrow(StoppingError);
  expect(callsOf(own, 'stop', 'remove')).toEqual([]);
});

it('a container that is being started is left alone', async () => {
  const own = aRecovery('waiting_input');
  own.podman.pause = async (label) => {
    if (label.startsWith('start')) {
      await stopUnneeded(own);
      await removeFinished(own);
    }
    return 'works';
  };
  await own.service.reply('go on', [], 1);
  expect(own.running).toEqual(['c2']);
  expect(own.session.container_id).toBe('c2');
  await stopUnneeded(own);
  expect(own.running).toEqual(['c2']);
});

it('a reply waits for the cleanup of its session', async () => {
  const own = aRecovery('waiting_input');
  const lost = own.podman.add(own.session.id, AGENT);
  const reached = Promise.withResolvers<undefined>();
  const gate = Promise.withResolvers<undefined>();
  own.podman.pause = async (label) => {
    if (label === `stop ${lost}`) {
      reached.resolve(undefined);
      await gate.promise;
    }
    return 'works';
  };
  const cleanup = stopUnneeded(own);
  await reached.promise;
  const reply = own.service.reply('go on', [], 1);
  for (let turn = 0; turn < 20; turn += 1) await new Promise(setImmediate);
  expect(own.podman.orders).toEqual([]);
  gate.resolve(undefined);
  await cleanup;
  expect((await reply).state).toBe('running');
  expect(own.running).toEqual(['c3']);
});

it('removes an ended container only after its session has read it', async () => {
  const own = aRecovery('running');
  own.podman.set('c1', ENDED);
  await removeFinished(own);
  expect(callsOf(own, 'remove')).toEqual([]);
  await own.world.report('completed');
  await removeFinished(own);
  expect([...own.podman.all.keys()]).toEqual([]);
});

it('a container started while the removal looks around keeps its log', async () => {
  const own = aRecovery('waiting_input');
  own.podman.pause = async (label) => {
    if (label !== 'list') return 'works';
    own.answer();
    await own.service.reply('go on', [], 1);
    own.podman.set('c2', ENDED);
    return 'works';
  };
  await removeFinished(own);
  expect(own.session.container_id).toBe('c2');
  expect(own.podman.all.has('c2')).toBe(true);
  expect((await own.service.reading.read('id', 'done')).state).toBe('completed');
  await removeFinished(own);
  expect(own.podman.all.has('c2')).toBe(false);
});

it('a report that the database refuses is saved before its container is removed', async () => {
  const own = aRecovery('waiting_input');
  own.podman.blocked = BLOCKED;
  const claim = vi.spyOn(own.records.events, 'claimNetworkReport').mockImplementationOnce(() => {
    throw new Error('disk full');
  });
  await removeFinished(own);
  expect(own.podman.all.has('c1')).toBe(true);
  await removeFinished(own);
  expect(claim).toHaveBeenCalledTimes(2);
  expect([own.podman.all.has('c1'), reportsOf(own)]).toEqual([false, 1]);
});

it('a report that can never be read keeps its container for three looks', async () => {
  const own = aRecovery('waiting_input');
  own.refuse('release');
  const kept: boolean[] = [];
  for (let look = 0; look < 3; look += 1) {
    await removeFinished(own);
    kept.push(own.podman.all.has('c1'));
  }
  expect(kept).toEqual([true, true, false]);
});

it('one container that cannot be removed does not hold back the next', async () => {
  const own = aRecovery('waiting_input');
  const next = own.podman.add(own.session.id, ENDED);
  own.refuse('remove c1');
  await removeFinished(own);
  expect([...own.podman.all.keys()]).toEqual(['c1']);
  expect(own.world.log.error).toHaveBeenCalledWith(expect.stringContaining('could not be removed'), expect.anything());
  expect(own.podman.calls).toContain(`remove ${next}`);
});

it('a look that finds nothing to do asks Podman only for the list', async () => {
  const own = aRecovery('waiting_input');
  await stopUnneeded(own);
  expect(own.podman.calls).toEqual(['list']);
});

it('nothing else changes the containers of a session during a removal', async () => {
  const own = aRecovery('waiting_input');
  const changed: string[] = [];
  const change = (): Promise<void> => own.world.stops.changeContainers(own.session.id, ({ id }) => Promise.resolve(void changed.push(id)));
  own.podman.pause = async (label) => {
    if (label.startsWith('remove')) await inNewContext(change);
    return 'works';
  };
  await removeFinished(own);
  expect([own.podman.all.size, changed]).toEqual([0, []]);
  await change();
  expect(changed).toHaveLength(1);
});

it('a finished turn is saved after a cleanup of its session', async () => {
  const own = aRecovery('running');
  const [reached, gate] = [Promise.withResolvers<undefined>(), Promise.withResolvers<undefined>()];
  const lost = own.podman.add(own.session.id, AGENT);
  own.podman.pause = async (label) => {
    if (label === `stop ${lost}`) {
      reached.resolve(undefined);
      await gate.promise;
    }
    return 'works';
  };
  const cleanup = stopUnneeded(own);
  await reached.promise;
  const report = own.world.report('completed');
  for (let turn = 0; turn < 20; turn += 1) await new Promise(setImmediate);
  expect(own.session.state).toBe('running');
  gate.resolve(undefined);
  await cleanup;
  expect((await report).state).toBe('completed');
});

it('a report that the database refuses does not hold up a cancel, and is not lost', async () => {
  const own = aRecovery('running');
  own.podman.blocked = BLOCKED;
  const claim = vi.spyOn(own.records.events, 'claimNetworkReport').mockImplementation(() => {
    throw new Error('no reports');
  });
  expect((await own.world.cancel()).state).toBe('cancelled');
  await removeFinished(own);
  expect([own.podman.all.has('c1'), reportsOf(own)]).toEqual([true, 0]);
  claim.mockRestore();
  await removeFinished(own);
  expect([own.podman.all.has('c1'), reportsOf(own)]).toEqual([false, 1]);
});

it('the removal takes only the containers that have ended', async () => {
  const own = aRecovery('waiting_input');
  const lost = own.podman.add(own.session.id, AGENT);
  await removeFinished(own);
  expect([...own.podman.all.keys()]).toEqual([lost]);
  expect(own.running).toEqual([lost]);
});

it('a container that ends by itself is no longer counted as stuck, and the next one is stopped at once', async () => {
  const own = aRecovery('waiting_input');
  const stuck = own.podman.add(own.session.id, AGENT);
  own.refuse('stop');
  await stopUnneeded(own);
  expect(own.world.cleanup.hasStopped(own.node, own.session.id)).toBe(false);
  own.answer();
  own.podman.set(stuck, ENDED);
  await stopUnneeded(own);
  expect(own.world.cleanup.hasStopped(own.node, own.session.id)).toBe(true);
  own.podman.add(own.session.id, AGENT);
  await stopUnneeded(own);
  expect(own.running).toEqual([]);
});
