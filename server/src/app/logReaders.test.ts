import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { ExecutorFailedError, NodeTimeoutError, NodeUnavailableError } from '../core/errors.ts';
import { changeSession, type Session } from '../core/session.ts';
import { later } from '../core/time.ts';
import { ReadingWorld } from '../test/readingWorld.ts';
import { StoppingDisk } from '../test/stoppingDisk.ts';
import { temporaryFolder } from '../test/storedSession.ts';
import { worldsOf } from '../test/sessionWorld.ts';
import { LogArchive } from './logArchive.ts';
import { stoppedBy, whileRunning } from './stops.ts';

const print = (world: ReadingWorld, ...lines: string[]): void => {
  world.lines = lines.map((line) => `${line}\n`);
};

function aBrokenReading(...lines: string[]): ReadingWorld {
  const world = new ReadingWorld();
  print(world, ...lines);
  world.isCutOff = true;
  return world;
}

const neverWaits = (): void => {
  throw new Error('the reader goes on');
};

it('a log that was cut off is read on from where it stopped', async () => {
  const world = aBrokenReading('id', 'tool');
  world.onWait = () => {
    print(world, 'id', 'tool', 'tool done', 'done');
    world.isCutOff = false;
  };
  await world.follow();
  expect(world.waits).toEqual([1]);
  expect(world.session.state).toBe('completed');
  expect(world.world.eventKinds().filter((kind) => kind === 'tool_call')).toHaveLength(1);
  expect(world.savedText()).toBe('id\ntool\ntool done\ndone\n');
});

it('an error of Podman takes the place of no line', async () => {
  const world = aBrokenReading();
  world.lines = ['id\n', 'a warning\n', 'waError: one\n', 'two\n'];
  world.onWait = () => {
    world.lines = ['id\n', 'a warning\n', 'wait\n'];
    world.isCutOff = false;
  };
  await world.follow();
  expect(world.waits).toEqual([1]);
  expect(world.session.state).toBe('waiting_input');
  expect(world.savedText()).toBe('id\na warning\nwaError: one\ntwo\nwait\n');
});

it.each([[[]], [['id']], [['id', 'a warning']]])('saved output is kept when the log cannot be read again: %j', async (again) => {
  const world = aBrokenReading('id', 'a warning', 'the last words');
  world.onWait = () => print(world, ...again, 'Error: gone');
  await world.follow();
  expect(world.waits).toHaveLength(5);
  expect(world.session.state).toBe('failed');
  const logs = path.join(world.folder, 'logs');
  const archive = new LogArchive({ logTurns: world.logTurns, spawn: neverWaits }, { folder: logs, maxStreamBytes: 1000 }, world.world.log);
  await archive.compress(world.session.id);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a file in the folder of this test
  const kept = gunzipSync(readFileSync(path.join(logs, world.session.id, 'stream.jsonl.gz'))).toString();
  const error = again.length === 0 ? '' : 'Error: gone\n';
  expect(kept).toBe(`id\na warning\nthe last words\n${error}`);
});

it('output that is saved already does not count twice against the limit', async () => {
  const text = 'x'.repeat(42);
  const world = aBrokenReading('id', text);
  world.onWait = () => {
    print(world, 'id', text, 'done');
    world.isCutOff = false;
  };
  await world.follow();
  expect(world.session.state).toBe('completed');
});

it('a line whose writing was cut short is saved and counted once', async () => {
  const folder = temporaryFolder();
  const world = new ReadingWorld({ folder });
  const text = 'x'.repeat(42);
  print(world, 'id', text);
  const disk = new StoppingDisk(folder);
  const read = world.output.read.bind(world.output);
  vi.spyOn(world.output, 'read').mockImplementationOnce((...place) => {
    let writes = 0;
    const breaks = disk.breaks.bind(disk);
    vi.spyOn(disk, 'breaks').mockImplementation((name) => {
      if (name === 'half of the write to stream.jsonl' && (writes += 1) === 2) disk.breakAt(0, 'the disk fails once');
      return breaks(name);
    });
    return read(...place);
  });
  world.onWait = () => {
    print(world, ...(world.waits.length === 1 ? ['id', 'Error: gone'] : ['id', text, 'wait']));
    world.isCutOff = world.waits.length === 1;
  };
  await world.follow();
  expect(world.waits).toEqual([1, 5]);
  expect(world.session.state).toBe('waiting_input');
  expect(world.savedText()).toBe(`id\nError: gone\n${text}\nwait\n`);
});

it('a log that never opens fails the session and stops its container', async () => {
  const world = aBrokenReading();
  await world.follow();
  expect(world.waits).toEqual([1, 5, 15, 30, 60]);
  expect(world.session).toMatchObject({
    state: 'failed',
    error_message: 'The session log cannot be read: log connection interrupted',
  });
  expect(world.world.podman.calls).toContain('stop c1');
});

it('new output starts the count of failed reads again', async () => {
  const world = aBrokenReading();
  world.onWait = () => {
    world.lines.push('tool\n');
    world.isCutOff = world.waits.length < 10;
  };
  await world.follow();
  expect(world.waits).toEqual(Array(10).fill(1));
});

it('a reading that went well for a minute starts the count again', async () => {
  const world = aBrokenReading();
  const read = world.output.read.bind(world.output);
  vi.spyOn(world.output, 'read').mockImplementation(async (...place) => {
    if (world.waits.length === 3) world.pass(60_000);
    await read(...place);
  });
  world.onWait = () => {
    world.isCutOff = world.waits.length < 5;
  };
  await world.follow();
  expect(world.waits).toEqual([1, 5, 15, 1, 5]);
});

it('reading ends when Podman goes away, and the session waits for it', async () => {
  const world = aBrokenReading('id');
  world.onWait = () => {
    world.world.podman.isAvailable = false;
  };
  await world.follow();
  expect(world.waits).toEqual([1]);
  expect(world.session).toMatchObject({ state: 'running', ending: true, recovery: { problem: { kind: 'node_unavailable' } } });
  expect(world.world.actions()).toEqual(['pause waiting c1']);
});

it('a session without a conversation is read again when Podman is back', async () => {
  const world = aBrokenReading('tool');
  world.readers.start(world.session.id, 'c1');
  world.world.podman.isAvailable = false;
  await world.runJobs();
  expect(world.waits).toEqual([]);
  expect(world.session).toMatchObject({ state: 'running', ending: false });
  await world.readers.startMissing();
  expect(world.jobs).toHaveLength(0);
  world.world.podman.isAvailable = true;
  await world.readers.startMissing();
  print(world, 'tool', 'done');
  world.isCutOff = false;
  await world.runJobs();
  expect(world.session.state).toBe('completed');
});

it('an exit code that cannot be trusted is asked again when Podman is back', async () => {
  const world = new ReadingWorld();
  print(world, 'tool');
  world.exitCode = 1;
  world.duringInspect = () => {
    world.world.podman.isAvailable = false;
  };
  world.readers.start(world.session.id, 'c1');
  await world.runJobs();
  expect(world.session).toMatchObject({ state: 'running', ending: false, stream_line_offset: 1 });
  expect(world.waits).toEqual([]);
  world.world.podman.isAvailable = true;
  world.duringInspect = () => undefined;
  await world.readers.startMissing();
  await world.runJobs();
  expect(world.session).toMatchObject({ state: 'failed', error_message: 'Container exit code: 1' });
});

it('an ended log is opened again only when Podman is back', async () => {
  const world = new ReadingWorld();
  print(world, 'id', 'done');
  world.world.podman.isAvailable = false;
  world.output.noteEnded('c1');
  world.readers.start(world.session.id, 'c1');
  await world.runJobs();
  expect(world.requests).toEqual([]);
  world.world.podman.isAvailable = true;
  await world.readers.startMissing();
  await world.runJobs();
  expect(world.requests).toHaveLength(1);
  expect(world.requests[0]?.follow).toBe(false);
  expect(world.session.state).toBe('completed');
});

it('a session that cannot be ended is tried again', async () => {
  const world = aBrokenReading();
  const { stops } = world.world;
  vi.spyOn(stops, 'end').mockRejectedValueOnce(new Error('podman stop failed'));
  await world.follow();
  expect(world.waits).toEqual([1, 5, 15, 30, 60, 60]);
  expect(world.session.state).toBe('failed');
});

it('nobody reads on after a stop that Podman refused', async () => {
  const world = new ReadingWorld();
  print(world, 'id', 'done');
  world.onWait = neverWaits;
  world.world.podman.pause = (label) => Promise.resolve(label === 'stop c1' ? 'refused' : 'works');
  const any = whileRunning(() => true);
  await world.world.stops.end(world.session.id, stoppedBy('stalled'), any);
  await world.follow();
  expect(world.requests).toEqual([]);
  expect(world.session).toMatchObject({ state: 'running', ending: true });
  world.world.podman.pause = () => Promise.resolve('works');
  expect((await world.world.stops.carryOut(world.session.id)).state).toBe('failed');
});

it('nobody reads the log of a session that is being cancelled', async () => {
  const world = new ReadingWorld();
  print(world, 'id', 'done');
  world.onWait = neverWaits;
  world.world.stops.acceptCancel(world.session.id);
  await world.follow();
  expect(world.requests).toEqual([]);
  expect(world.session.state).toBe('running');
  await world.world.stops.carryOut(world.session.id);
  await world.follow();
  expect(world.requests).toEqual([]);
  expect(world.session.state).toBe('cancelled');
});

it.each(['late', 'refused'] as const)('a question is kept when stopping its container fails once: %s', async (outcome) => {
  const world = new ReadingWorld();
  print(world, 'id', 'wait');
  const failures = [outcome];
  world.world.podman.pause = (label) => Promise.resolve(label === 'stop c1' ? (failures.pop() ?? 'works') : 'works');
  await world.follow();
  expect(world.session.state).toBe('waiting_input');
});

it('a reader that would give up leaves the session to its cancel', async () => {
  const world = aBrokenReading();
  const { stops } = world.world;
  const end = stops.end.bind(stops);
  vi.spyOn(stops, 'end').mockImplementation((...reason) => {
    stops.acceptCancel(world.session.id);
    return end(...reason);
  });
  await world.follow();
  expect(world.waits).toEqual([1, 5, 15, 30, 60]);
  expect(world.session).toMatchObject({ state: 'running', cancelling: true });
  expect((await stops.carryOut(world.session.id)).state).toBe('cancelled');
});

it('a reader that would give up leaves the next container alone', async () => {
  const world = aBrokenReading();
  const { stops } = world.world;
  const end = stops.end.bind(stops);
  vi.spyOn(stops, 'end').mockImplementation((...reason) => {
    world.records.sessions.updateSession(changeSession(world.session, { container_id: 'c2' }));
    return end(...reason);
  });
  await world.follow('c1');
  expect(world.waits).toEqual([1, 5, 15, 30, 60]);
  expect(world.session).toMatchObject({ state: 'running', container_id: 'c2', ending: false });
});

it('the reader of an old container leaves the next one alone', async () => {
  const world = new ReadingWorld();
  print(world, 'id', 'wait');
  const read = world.output.read.bind(world.output);
  vi.spyOn(world.output, 'read').mockImplementation(async (...place) => {
    await read(...place);
    world.goOn();
    world.world.podman.isAvailable = false;
    throw new Error('the log could not be closed');
  });
  await world.follow('c1');
  expect(world.session).toMatchObject({ state: 'running', container_id: 'c2', ending: false });
});

it('a late reader of an old container does not read the next one', async () => {
  const world = new ReadingWorld();
  await world.read('id', 'wait');
  world.goOn();
  print(world, 'id', 'done');
  await world.follow('c1');
  await world.output.read(world.session.id, 'c1');
  expect(world.session.state).toBe('running');
  expect(world.requests).toHaveLength(1);
});

it('a late report about an old container changes nothing', async () => {
  const world = new ReadingWorld();
  const old = world.session;
  await world.read('id', 'wait');
  world.goOn();
  const before = world.session;
  await world.holds.holdForProblem(old, new NodeUnavailableError());
  expect(world.session).toEqual(before);
  const { calls } = world.world.podman;
  const asked = [...calls];
  await world.holds.holdForProblem(before, new NodeUnavailableError());
  expect(world.world.actions()).toEqual(['end carried_out c1', 'pause waiting c2']);
  expect(calls, 'an outage is noted without asking Podman').toEqual(asked);
});

it('an outage is not noted while the session is being closed', async () => {
  const world = new ReadingWorld();
  const before = world.session;
  world.world.stops.acceptCancel(before.id);
  await world.holds.holdForProblem(before, new NodeUnavailableError());
  expect(world.world.actions()).toEqual(['cancel waiting']);
});

it('a problem of a running session is not noted while Podman answers, and one of a waiting session is', async () => {
  const world = new ReadingWorld();
  await world.holds.holdForProblem(world.session, new NodeTimeoutError());
  expect(world.world.actions()).toEqual([]);
  await world.read('id', 'quota');
  await world.holds.holdForProblem(world.session, new ExecutorFailedError('no image'));
  expect(world.session).toMatchObject({
    state: 'paused_limit',
    paused_limit: { resume_at: later(world.world.now, 60_000) },
    recovery: { failed_resumes: 1, problem: { kind: 'retrying', error: 'no image' } },
  });
});

it('a container gets one reader', async () => {
  const world = new ReadingWorld();
  print(world, 'id', 'wait');
  world.readers.start(world.session.id, 'c1');
  world.readers.start(world.session.id, 'c1');
  await world.readers.startMissing();
  expect(world.jobs).toHaveLength(1);
  await world.runJobs();
  expect(world.session.state).toBe('waiting_input');
  await world.readers.startMissing();
  world.goOn();
  await world.readers.startMissing();
  expect(world.jobs).toHaveLength(1);
  print(world, 'id', 'done');
  await world.runJobs();
  expect(world.session.state).toBe('completed');
});

it('a restart starts one reader for a container that still runs', async () => {
  const world = new ReadingWorld();
  print(world, 'id', 'done');
  world.restart();
  await world.readers.startMissing();
  await world.readers.startMissing();
  expect(world.jobs).toHaveLength(1);
  await world.runJobs();
  expect(world.session.state).toBe('completed');
});

it('each reader starts only if Podman still answers', async () => {
  const newWorld = worldsOf();
  const [first] = [newWorld('running'), newWorld('running')];
  const world = new ReadingWorld({ world: first });
  const answers = [false, true, false];
  vi.spyOn(world.world.podman, 'isAvailable', 'get').mockImplementation(() => answers.pop() ?? true);
  const running = first.records.sessions.listRunningSessions();
  vi.spyOn(first.records.sessions, 'listRunningSessions').mockReturnValue(
    running.map((session, number): Session => ({ ...session, container_id: `c${String(number)}` })),
  );
  await world.readers.startMissing();
  expect(world.jobs, 'a node that is down is asked once').toHaveLength(0);
  await world.readers.startMissing();
  expect(world.jobs).toHaveLength(1);
  await world.readers.startMissing();
  expect(world.jobs).toHaveLength(2);
});

it('a node that cannot be asked does not hold up the readers of another', async () => {
  const world = new ReadingWorld();
  const { sessions } = world.records;
  const unknown: Session = { ...world.session, node_id: 'gone', container_id: 'c9' };
  vi.spyOn(sessions, 'listRunningSessions').mockReturnValue([unknown, world.session]);
  world.unknownNode = 'gone';
  await world.readers.startMissing();
  expect(world.jobs).toHaveLength(1);
});

it('a reader that ends unexpectedly is replaced', async () => {
  const world = aBrokenReading();
  world.onWait = neverWaits;
  world.readers.start(world.session.id, 'c1');
  await expect(world.runJobs()).rejects.toThrow('the reader goes on');
  expect(world.session.state).toBe('running');
  await world.readers.startMissing();
  expect(world.jobs).toHaveLength(1);
  print(world, 'id', 'done');
  world.isCutOff = false;
  await world.runJobs();
  expect(world.session.state).toBe('completed');
});

it('no reader is started for a session that has ended or is being ended', async () => {
  const world = new ReadingWorld();
  world.world.stops.acceptCancel(world.session.id);
  await world.readers.startMissing();
  await world.world.stops.carryOut(world.session.id);
  await world.readers.startMissing();
  expect(world.jobs).toEqual([]);
});

it('a session counts as quiet only from the start of its reader', () => {
  const world = new ReadingWorld();
  const begun = world.world.now;
  const earlier = later(begun, -60_000);
  world.pass(45 * 60_000);
  expect(world.readers.quietFrom(world.session, earlier)).toBe(world.world.now);
  const started = world.world.now;
  world.readers.start(world.session.id, 'c1');
  world.pass(60_000);
  expect(world.readers.quietFrom(world.session, earlier)).toBe(started);
  expect(world.readers.quietFrom(world.session, world.world.now)).toBe(world.world.now);
});

it('a database that refuses does not end the reading', async () => {
  const world = aBrokenReading('id');
  world.onWait = () => {
    vi.restoreAllMocks();
    print(world, 'id', 'done');
    world.isCutOff = false;
  };
  vi.spyOn(world.records.sessions, 'getSession').mockImplementation(() => {
    throw new Error('database is locked');
  });
  await world.readers.follow({ id: world.world.session.id, container: 'c1' });
  expect(world.waits).toEqual([1]);
  expect(world.session.state).toBe('completed');
});
