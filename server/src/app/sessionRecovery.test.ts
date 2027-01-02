import { expect, it, vi } from 'vitest';
import { NodeUnavailableError } from '../core/errors.ts';
import { changeSession } from '../core/session.ts';
import { later } from '../core/time.ts';
import { anEndedStep, aRecovery, type LeftLog, type RecoveryWorld } from '../test/recoveryWorld.ts';
import { idOf } from '../test/samples.ts';
import { anotherSession } from '../test/storedSession.ts';
import { sql } from '../database/sql.ts';

const AGENT = { running: true, started: true };
const ENDED = { running: false, started: true, network_open: false, exit_code: 0 };
const MISSING = 'Managed container is missing';
const LOG = 'id\ndone\n';
const LINES = 'id\nprogress\ndone\n';

async function cleanUpForHours(own: RecoveryWorld): Promise<void> {
  for (let round = 0; round < 40; round += 1) {
    own.world.now = later(own.world.now, 360_000);
    await own.world.cleanup.stopUnneeded(own.node);
    await own.world.cleanup.removeFinished(own.node);
    await own.service.reading.readers.startMissing();
  }
  expect(own.service.reading.jobs, 'no reader follows the session').toEqual([]);
}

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
      ['paused_limit', true],
      ['waiting_input', true],
    ] as const) {
      const own = withoutContainers(aRecovery(situation));
      if (isThere)
        own.podman.all.set('c1', { id: 'c1', session: own.session.id, attempt: null, network_open: true, exit_code: null, ...AGENT });
      own.world.stops[accept](own.session.id);
      const before = own.session;
      await own.recoverAfterARestart();
      await cleanUpForHours(own);
      expect(own.session).toEqual(before);
      expect(own.podman.calls.filter((call) => call !== 'list')).toEqual([]);
      await own.carryOutWaiting();
      const isCancelled = accept === 'acceptCancel' || situation === 'running' || situation === 'provisioning';
      expect([own.session.state, own.running]).toEqual([isCancelled ? 'cancelled' : situation, []]);
      expect(own.session.archived_at !== null).toBe(accept === 'acceptArchive');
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
  const stops = own.podman.calls.length;
  await own.recoverAfterARestart();
  await cleanUpForHours(own);
  expect(own.session).toEqual(before);
  expect(own.podman.calls.slice(stops).filter((call) => call !== 'list')).toEqual([]);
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
  own.podman.isAvailable = true;
  own.podman.networksProblem = null;
  own.podman.onNetworks = () => undefined;
  await own.recoverAfterARestart();
  expect(own.compressions).toHaveLength(1);
});

it('only the logs of archived sessions of this node are compressed', async () => {
  const { own, log } = await withLeftoverLog({ isArchived: false });
  const others = ['notes', idOf(901)].map((name) => own.writeLog(name, LOG));
  await own.recoverAfterARestart();
  expect(own.compressions).toEqual([]);
  expect([log, ...others].map((each) => each.text())).toEqual([LOG, LOG, LOG]);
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
  await own.recoverAfterARestart();
  expect(own.compressions).toHaveLength(1);
});

it('an archived session whose row is damaged does not hold up the recovery of the others', async () => {
  const { own } = await withLeftoverLog({ isArchived: true });
  const damaged = anotherSession(9, { state: 'completed', archived_at: own.world.now });
  own.records.sessions.createSession(damaged);
  own.writeLog(damaged.id, LOG);
  own.world.database.run(sql`UPDATE sessions SET recovery_json = 'damaged' WHERE id = ${damaged.id}`);
  expect(() => own.records.sessions.getSession(damaged.id)).toThrow();
  await own.recoverAfterARestart();
  await own.compressions[0]?.();
  expect(own.compressions).toHaveLength(1);
  expect(own.session.archived_at).not.toBeNull();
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

it('a cancel waits for a container that outlives a restart, and no agent follows it', async () => {
  const own = aRecovery('waiting_input');
  const left = own.podman.add(own.session.id, AGENT);
  own.refuse('stop');
  await own.recoverAfterARestart();
  own.service.service.cancel(own.session.id);
  await own.service.runJobs();
  expect([own.session.state, own.session.cancelling, own.running]).toEqual(['waiting_input', true, [left]]);
  await expect(own.service.reply('go on', [], 1)).rejects.toThrow();
  expect(own.running).toEqual([left]);
  own.answer();
  await own.recoverAfterARestart();
  await own.carryOutWaiting();
  expect([own.session.state, own.running]).toEqual(['cancelled', []]);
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
  const { sessions } = own.records;
  const update = sessions.updateSession.bind(sessions);
  const spy = vi.spyOn(sessions, 'updateSession').mockImplementation((session) => {
    if (session.stream_line_offset === 3) throw new Error('cut off');
    update(session);
  });
  await expect(reading.read('id', 'progress', 'done')).rejects.toThrow('cut off');
  spy.mockRestore();
  expect([own.session.stream_line_offset, reading.savedText()]).toEqual([2, LINES]);
  own.podman.set('c1', { running });
  await own.recoverAfterARestart();
  await reading.readers.startMissing();
  await reading.runJobs();
  expect([own.session.state, own.session.stream_line_offset]).toEqual(['completed', 3]);
  expect(own.world.eventKinds().filter((kind) => kind === 'tool_call')).toHaveLength(1);
  const counted = reading.records.usage.usageByModel(own.session.id);
  expect([...counted.values()]).toMatchObject([{ input_tokens: 7, output_tokens: 4 }]);
  await own.world.archive();
  await own.recoverAfterARestart();
  await own.compressions[0]?.();
  expect(own.logOf(own.session.id).archived()).toBe(LINES);
});

it('a recovered session is read only once Podman answers', async () => {
  const own = aRecovery('running');
  const { reading } = own.service;
  reading.lines = ['id\n', 'done\n'];
  await own.recoverAfterARestart();
  own.podman.isAvailable = false;
  for (let round = 0; round < 3; round += 1) {
    await reading.readers.startMissing();
    expect(reading.jobs).toEqual([]);
    own.world.now = later(own.world.now, 60_000);
  }
  expect([own.session.state, reading.savedText()]).toEqual(['running', '']);
  own.podman.isAvailable = true;
  await reading.readers.startMissing();
  await reading.runJobs();
  expect(own.session.state).toBe('completed');
});

interface Output {
  readonly lines: readonly string[];
  readonly exitCode?: number;
}

async function endAfterAnOutage({ lines, exitCode = 0 }: Output, running: boolean, answers: number | null): Promise<unknown[]> {
  const own = aRecovery('running');
  const { reading } = own.service;
  reading.lines = lines.map((line) => `${line}\n`);
  reading.exitCode = exitCode;
  own.records.sessions.updateSession(changeSession(own.session, { provider_session_id: null }));
  own.podman.set('c1', running ? AGENT : { ...ENDED, exit_code: exitCode });
  await own.recoverAfterARestart();
  let left = answers ?? Infinity;
  const answersStill = (): boolean => {
    left -= 1;
    return left >= 0;
  };
  own.podman.isThere = answersStill;
  own.podman.pause = () => {
    if (!answersStill()) own.podman.isAvailable = false;
    return Promise.resolve(own.podman.isAvailable ? 'works' : 'refused');
  };
  const work = async (): Promise<void> => {
    await reading.readers.startMissing();
    await reading.runJobs();
  };
  await work();
  own.podman.isAvailable = true;
  own.podman.isThere = () => true;
  own.answer();
  own.world.now = later(own.world.now, 60_000);
  await own.carryOutWaiting();
  await work();
  return [own.session.state, own.session.error_message, reading.savedText(), own.podman.orders.length];
}

it.each([
  ['completed', { lines: ['id', 'done'] }],
  ['waiting_input', { lines: ['id', 'wait'] }],
  ['waiting_input', { lines: ['new kind', 'id', 'wait'] }],
  ['failed', { lines: ['id'], exitCode: 1 }],
  ['failed', { lines: [], exitCode: 1 }],
  ['failed', { lines: [] }],
] as const)(
  'an outage changes nothing for an ended container, nor before the agent names its conversation: %s after %j',
  async (state, output) => {
    const lines: readonly string[] = output.lines;
    for (const running of [true, false]) {
      const undisturbed = await endAfterAnOutage(output, running, null);
      expect(undisturbed[0]).toBe(state);
      const untilItIsNamed = lines.includes('id') ? lines.indexOf('id') + 2 : 12;
      for (let answers = 0; answers < (running ? untilItIsNamed : 12); answers += 1) {
        expect(await endAfterAnOutage(output, running, answers), `${String(answers)} answers`).toEqual(undisturbed);
      }
    }
  },
);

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
  for (let answers = 0; answers < 14; answers += 1) {
    const own = aRecovery('running');
    own.podman.add(own.session.id, AGENT);
    let left = answers;
    own.podman.pause = () => {
      if (left === 0) own.podman.isAvailable = false;
      left -= 1;
      return Promise.resolve('works');
    };
    const gone = anotherSession(9, { state: 'failed', archived_at: own.world.now });
    own.records.sessions.createSession(gone);
    own.podman.add(gone.id, AGENT);
    own.writeLog(gone.id, LOG);
    await own.watch.look(own.node);
    const isRecovered = own.watch.isRecovered(own.node);
    recovered.push(isRecovered);
    expect(isRecovered).toBe(own.podman.isAvailable);
    expect(own.compressions).toHaveLength(isRecovered ? 1 : 0);
    if (isRecovered) expect([own.running, own.podman.running(gone.id)]).toEqual([['c1'], []]);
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
