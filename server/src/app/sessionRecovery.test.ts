import { expect, it, vi } from 'vitest';
import { NodeUnavailableError } from '../core/errors.ts';
import { changeSession } from '../core/session.ts';
import { later } from '../core/time.ts';
import { anEndedStep, aRecovery, type LeftLog, type RecoveryWorld } from '../test/recoveryWorld.ts';
import { idOf } from '../test/samples.ts';
import { anotherSession } from '../test/storedSession.ts';

const AGENT = { running: true, started: true };
const ENDED = { running: false, started: true, network_open: false, exit_code: 0 };
const MISSING = 'Managed container is missing';
const LOG = 'id\ndone\n';

const withoutContainers = (own: RecoveryWorld): RecoveryWorld => {
  own.podman.all.clear();
  return own;
};

it('a session goes on with its container after a restart, and its log from where it was', async () => {
  const own = aRecovery('running');
  own.records.sessions.updateSession(changeSession(own.session, { stream_line_offset: 2 }));
  const before = own.session;
  await own.recoverAfterARestart();
  expect(own.session).toEqual(before);
  expect(own.running).toEqual(['c1']);
  await own.service.reading.readers.startMissing();
  expect(own.service.reading.jobs).toHaveLength(1);
});

it.each([
  ['still runs', AGENT, false],
  ['has ended', ENDED, true],
])('a start that was cut off before it was saved is taken over when its container %s', async (_, fields, hasEnded) => {
  const own = aRecovery('provisioning');
  own.podman.add(own.session.id);
  const started = own.podman.add(own.session.id, fields);
  await own.recoverAfterARestart();
  expect([own.session.state, own.session.container_id, own.session.stream_line_offset]).toEqual(['running', started, 0]);
  expect(own.world.eventKinds()).toContain('state_changed');
  expect([...own.podman.all.keys()]).toEqual([started]);
  expect(own.service.reading.output.hasEnded(started)).toBe(hasEnded);
});

it('a start that was cut off before its container started fails, and the container goes', async () => {
  const own = aRecovery('provisioning');
  const left = own.podman.add(own.session.id);
  await own.recoverAfterARestart();
  expect([own.session.state, own.session.error_message]).toEqual(['failed', MISSING]);
  expect(own.podman.calls).toContain(`discard ${left}`);
  expect(own.podman.all.size).toBe(0);
});

it('a running session fails when only another container of it is left, which is stopped', async () => {
  const own = withoutContainers(aRecovery('running'));
  own.podman.add(own.session.id, AGENT);
  await own.recoverAfterARestart();
  expect([own.session.state, own.session.error_message, own.session.container_id]).toEqual(['failed', MISSING, 'c1']);
  expect(own.running).toEqual([]);
});

it('a reply that was cut off before it was saved leaves the question open and no agent', async () => {
  const own = aRecovery('waiting_input');
  own.podman.add(own.session.id, AGENT);
  await own.recoverAfterARestart();
  expect([own.session.state, own.session.container_id, own.running]).toEqual(['waiting_input', 'c1', []]);
  expect((await own.service.reply('go on', [], 1)).state).toBe('running');
  expect(own.running).toHaveLength(1);
});

it.each(['acceptCancel', 'acceptArchive'] as const)(
  'the recovery leaves a session to its %s, with and without a container',
  async (accept) => {
    for (const [situation, isThere] of [
      ['running', true],
      ['running', false],
      ['provisioning', true],
      ['provisioning', false],
    ] as const) {
      const own = withoutContainers(aRecovery(situation));
      if (isThere)
        own.podman.all.set('c1', { id: 'c1', session: own.session.id, attempt: null, network_open: true, exit_code: null, ...AGENT });
      own.world.stops[accept](own.session.id);
      const before = own.session;
      await own.recoverAfterARestart();
      await own.world.cleanup.removeFinished(own.node);
      expect(own.session).toEqual(before);
      expect(own.podman.calls.filter((call) => call !== 'list')).toEqual([]);
      await own.carryOutWaiting();
      expect([own.session.state, own.running]).toEqual(['cancelled', []]);
    }
  },
);

it.each([true, false])('the recovery leaves a session to its saved end, container there: %s', async (isThere) => {
  const own = aRecovery('running');
  own.refuse('stop');
  await own.world.report('completed');
  own.answer();
  if (!isThere) own.podman.all.clear();
  const before = own.session;
  expect(before.ending).toBe(true);
  await own.recoverAfterARestart();
  expect(own.session).toEqual(before);
  await own.carryOutWaiting();
  expect([own.session.state, own.running]).toEqual(['completed', []]);
});

it('a cancel that comes while the containers are listed wins over a missing container', async () => {
  const own = withoutContainers(aRecovery('running'));
  own.podman.pause = (label) => {
    if (label === 'list' && !own.session.cancelling) own.world.stops.acceptCancel(own.session.id);
    return Promise.resolve('works');
  };
  await own.recover();
  expect([own.session.state, own.session.cancelling]).toEqual(['running', true]);
});

it('a container without a session is discarded, and gets no reader', async () => {
  const own = aRecovery('waiting_input');
  const orphan = own.podman.add(idOf(900), AGENT);
  await own.recoverAfterARestart();
  expect(own.podman.all.has(orphan)).toBe(false);
  expect(own.service.reading.jobs).toEqual([]);
});

it('sessions of another node are not judged', async () => {
  const own = withoutContainers(aRecovery('running'));
  const before = own.session;
  await own.recovery.recover(idOf(77));
  expect(own.session).toEqual(before);
  await own.recover();
  expect(own.session.state).toBe('failed');
});

it('nothing is judged while the containers cannot be listed or Podman does not answer', async () => {
  const own = withoutContainers(aRecovery('running'));
  const before = own.session;
  own.refuse('list');
  await expect(own.recover()).rejects.toThrow('list failed');
  own.answer();
  own.podman.isAvailable = false;
  await expect(own.recover()).rejects.toThrow(NodeUnavailableError);
  expect(own.session).toEqual(before);
});

interface Left {
  readonly log: LeftLog;
  readonly own: RecoveryWorld;
}

async function withLeftoverLog({ isArchived }: { isArchived: boolean }): Promise<Left> {
  const own = aRecovery('waiting_input');
  if (isArchived) await own.world.archive();
  return { own, log: own.writeLog(own.session.id, LOG) };
}

it('the next start compresses a log that was left over, in the background and once', async () => {
  const { own, log } = await withLeftoverLog({ isArchived: true });
  await own.recoverAfterARestart();
  expect(own.compressions).toHaveLength(1);
  expect(log.text()).toBe(LOG);
  await own.compressions[0]?.();
  expect(log.archived()).toBe(LOG);
  expect(log.text()).toBeNull();
  await own.recoverAfterARestart();
  expect(own.compressions).toEqual([]);
});

it('a log waits while the container of its session still runs', async () => {
  const { own, log } = await withLeftoverLog({ isArchived: true });
  own.podman.add(own.session.id, AGENT);
  own.refuse('stop');
  await own.recoverAfterARestart();
  expect(own.compressions).toEqual([]);
  expect(log.text()).toBe(LOG);
  own.answer();
  await own.recoverAfterARestart();
  expect(own.compressions).toHaveLength(1);
});

it('a log waits for a recovery that Podman answers to its end', async () => {
  const { own } = await withLeftoverLog({ isArchived: true });
  own.podman.networksProblem = new NodeUnavailableError();
  own.podman.onNetworks = () => void (own.podman.isAvailable = false);
  await expect(own.recoverAfterARestart()).rejects.toThrow(NodeUnavailableError);
  expect(own.compressions).toEqual([]);
});

it('only the logs of archived sessions of this node are compressed', async () => {
  const { own } = await withLeftoverLog({ isArchived: false });
  for (const name of ['notes', idOf(901)]) own.writeLog(name, LOG);
  await own.recoverAfterARestart();
  expect(own.compressions).toEqual([]);
  await own.world.archive();
  await own.recovery.recover(idOf(77));
  expect(own.compressions).toEqual([]);
});

it('a session that is archived during the recovery is left to the next start', async () => {
  const { own } = await withLeftoverLog({ isArchived: false });
  own.podman.onNetworks = () => own.records.sessions.updateSession(changeSession(own.session, { archived_at: later(own.world.now, 1) }));
  await own.recover();
  expect(own.session.archived_at).not.toBeNull();
  expect(own.compressions).toEqual([]);
});

it('work that comes back waits for a container that outlives a restart, and goes on once it has stopped', async () => {
  const own = await anEndedStep();
  const left = own.podman.add(own.session.id, AGENT);
  const sendBack = (): Promise<unknown> => own.service.service.continueWork(own.session, 'again', () => undefined);
  own.refuse('stop');
  await own.recoverAfterARestart();
  expect(own.running).toEqual([left]);
  expect(await own.world.containers.mayStillRun(own.session)).toBe(true);
  await expect(sendBack()).rejects.toThrow('did not stop');
  expect([own.session.state, own.running]).toEqual(['completed', [left]]);
  own.answer();
  await own.recoverAfterARestart();
  expect(own.running).toEqual([]);
  expect(await own.world.containers.mayStillRun(own.session)).toBe(false);
  await sendBack();
  expect(own.session.state).toBe('running');
  expect(own.running).toHaveLength(1);
});

it('two sessions are recovered in one look, each for itself', async () => {
  const own = aRecovery('waiting_input');
  const [lost, kept] = [anotherSession(7, { state: 'provisioning' }), anotherSession(8, { state: 'provisioning' })];
  for (const session of [lost, kept]) own.records.sessions.createSession(session);
  const container = own.podman.add(kept.id, AGENT);
  await own.recover();
  const stateOf = ({ id }: { id: string }) => own.records.sessions.getSession(id);
  expect(stateOf(lost).state).toBe('failed');
  expect([stateOf(kept).state, stateOf(kept).container_id]).toEqual(['running', container]);
});

it.each([true, false])('a log is read on where it was after a restart, and no line counts twice: still running %s', async (running) => {
  const own = aRecovery('running');
  const { reading } = own.service;
  reading.isCutOff = true;
  await expect(reading.read('id', 'progress')).rejects.toThrow('interrupted');
  expect(own.session.stream_line_offset).toBe(2);
  own.podman.set('c1', { running });
  await own.recoverAfterARestart();
  reading.isCutOff = false;
  reading.lines.push('done\n');
  await reading.readers.startMissing();
  await reading.runJobs();
  expect([own.session.state, own.session.stream_line_offset]).toEqual(['completed', 3]);
  expect(reading.savedText()).toBe('id\nprogress\ndone\n');
  expect(own.world.eventKinds().filter((kind) => kind === 'tool_call')).toHaveLength(1);
});

it.each([true, false])('an outage before the agent names its conversation loses no output, container running: %s', async (running) => {
  const own = aRecovery('running');
  const { reading } = own.service;
  reading.lines = ['id\n', 'done\n'];
  own.records.sessions.updateSession(changeSession(own.session, { provider_session_id: null }));
  own.podman.set('c1', running ? AGENT : ENDED);
  await own.recoverAfterARestart();
  await reading.readers.startMissing();
  own.podman.isAvailable = false;
  await reading.runJobs();
  await reading.readers.startMissing();
  expect([own.session.state, reading.jobs]).toEqual(['running', []]);
  own.podman.isAvailable = true;
  await reading.readers.startMissing();
  await reading.runJobs();
  expect(own.session.state).toBe('completed');
  expect(reading.savedText()).toBe('id\ndone\n');
});

it('a question that waited for its container can be answered after a restart', async () => {
  const own = aRecovery('running');
  own.refuse('stop');
  await own.service.reading.read('id', 'wait');
  expect([own.session.state, own.session.ending]).toEqual(['running', true]);
  own.answer();
  await own.recoverAfterARestart();
  await own.carryOutWaiting();
  expect((await own.service.reply()).state).toBe('running');
  expect(own.running).toHaveLength(1);
});

it('a cancel removes a container that a cut-off reply left', async () => {
  const own = aRecovery('waiting_input');
  const left = own.podman.add(own.session.id);
  own.restart();
  await own.world.cancel();
  expect(own.session.state).toBe('cancelled');
  expect(own.podman.calls).toContain(`discard ${left}`);
});

it('a recovery is over only if Podman answered to its end', async () => {
  const recovered: boolean[] = [];
  for (let answers = 0; answers < 8; answers += 1) {
    const own = aRecovery('running');
    own.podman.add(own.session.id, AGENT);
    let left = answers;
    own.podman.pause = () => {
      if (left === 0) own.podman.isAvailable = false;
      left -= 1;
      return Promise.resolve('works');
    };
    await own.watch.look(own.node);
    recovered.push(own.watch.isRecovered(own.node));
    expect(own.watch.isRecovered(own.node)).toBe(own.podman.isAvailable);
  }
  expect([recovered[0], recovered.at(-1)]).toEqual([false, true]);
});

it.each([true, false])(
  'a start that is saved as failed while the containers are listed stays failed, container there: %s',
  async (isThere) => {
    const own = aRecovery('provisioning');
    if (isThere) own.podman.add(own.session.id, AGENT);
    own.podman.pause = async (label) => {
      if (label === 'list' && own.session.state === 'provisioning') await own.world.launches.failStart(own.session.id, 'no image');
      return 'works';
    };
    await own.recover();
    expect([own.session.state, own.session.error_message, own.running]).toEqual(['failed', 'no image', []]);
  },
);

it('a recovery begins only when Podman answers', async () => {
  const own = aRecovery('running');
  own.podman.isThere = () => false;
  await expect(own.recover()).rejects.toThrow(NodeUnavailableError);
  expect(own.podman.calls).toEqual([]);
});

it('a start that is saved as failed right before its container is taken over keeps what was saved', async () => {
  const own = aRecovery('provisioning');
  own.podman.add(own.session.id, AGENT);
  const { stops, launches } = own.world;
  const save = stops.saveAlone.bind(stops);
  let failed: unknown = null;
  vi.spyOn(stops, 'saveAlone').mockImplementationOnce(async (id, change) => {
    await launches.failStart(id, 'no image');
    failed = own.session;
    return save(id, change);
  });
  await own.recover();
  expect(own.session).toMatchObject({ state: 'failed', error_message: 'no image', container_id: null });
  expect(own.session).toEqual(failed);
});

it('the log of a container that is taken over is read from its first line', async () => {
  const own = aRecovery('provisioning');
  own.records.sessions.updateSession(changeSession(own.session, { stream_line_offset: 5 }));
  const started = own.podman.add(own.session.id, AGENT);
  await own.recoverAfterARestart();
  expect([own.session.container_id, own.session.stream_line_offset]).toEqual([started, 0]);
});
