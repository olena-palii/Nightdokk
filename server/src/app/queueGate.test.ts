import { expect, it } from 'vitest';
import { Ending } from '../core/endings.ts';
import { DiskFullError, ExecutorFailedError } from '../core/errors.ts';
import { create } from '../core/model.ts';
import { QueueHold } from '../core/starts.ts';
import { later } from '../core/time.ts';
import { SqliteActionRepository } from '../database/actions.ts';
import { serverDisk } from './serverDisk.ts';
import { fullWorld, MINUTE, notAllowed, OTHER, repeated, RunWorld } from '../test/runWorld.ts';
import { ID, NOW } from '../test/samples.ts';

const HOUR = 60 * MINUTE;
const lostDisk = () => serverDisk('/no-such-folder').checkFreeSpace();
const SIGNED_OUT = create(QueueHold, { kind: 'signed_out', provider: 'codex', message: 'Signed out of codex' });

it.each(['diskFull', 'imageMissing'] as const)(
  'a problem of the computer leaves the queue as it is until it is gone: %s',
  async (problem) => {
    const { world, working } = await fullWorld();
    const waiting = await world.startMany(4);
    world.finish(...working);
    world.computer[problem] = true;
    await world.tick(1000);
    await world.tick(9 * HOUR);
    expect(world.statesOf(waiting)).toEqual(repeated('queued', 4));
    expect(world.shownHolds()).toEqual([[problem === 'diskFull' ? 'disk_full' : 'image_missing', null, null]]);

    world.computer[problem] = false;
    await world.tick(1000);
    expect(world.statesOf(waiting)).toEqual([...repeated('running', 3), 'queued']);
    expect(world.shownHolds()).toEqual([]);
  },
);

it('a usage limit holds the queue and after the reset the paused runs go first', async () => {
  const { world, working } = await fullWorld();
  const waiting = await world.startMany(4);
  const reset = later(NOW, 5 * MINUTE);
  for (const id of working) world.pause(id, later(reset, MINUTE), { limit_reset: reset });
  await world.tick(MINUTE);
  expect(world.statesOf(working)).toEqual(repeated('paused_limit', 3));
  expect(world.statesOf(waiting)).toEqual(repeated('queued', 4));
  expect(world.shownHolds()).toEqual([['usage_limit', 'codex', later(NOW, 6 * MINUTE)]]);

  world.goOn(...working);
  await world.tick(5 * MINUTE);
  expect(world.statesOf(working)).toEqual(repeated('running', 3));
  expect(world.statesOf(waiting)).toEqual(repeated('queued', 4));

  world.finish(working[0] ?? '');
  await world.tick(1000);
  expect(world.statesOf(waiting)).toEqual(['running', ...repeated('queued', 3)]);
});

it('a limit without a known reset holds the queue until the paused run continues', async () => {
  const { world, working } = await fullWorld();
  const [first = '', ...others] = working;
  const waiting = await world.start();
  const nextTry = later(NOW, HOUR);
  world.pause(first, nextTry, { next_limit_try: nextTry });
  await world.tick(59 * MINUTE);
  expect(world.statesOf([waiting])).toEqual(['queued']);

  world.finish(...others);
  world.changeStep(first, { state: 'running', paused_limit: null });
  await world.tick(MINUTE);
  expect(world.statesOf([first, waiting])).toEqual(['running', 'queued']);
  await world.tick(MINUTE);
  expect(world.statesOf([first, waiting])).toEqual(['running', 'running']);
});

it('another provider is not held and its broken run fails alone', async () => {
  const { world, working } = await fullWorld();
  const first = await world.start();
  const other = await world.start(OTHER);
  world.pause(working[0] ?? '', later(NOW, 6 * MINUTE), { limit_reset: later(NOW, 5 * MINUTE) });
  await world.tick();
  expect(world.statesOf([first, other])).toEqual(['queued', 'failed']);
  expect(world.runs.getRun(other).failure).toMatchObject({ error: "No provider is configured as 'claude'" });
});

it('a new run waits too when the queue is empty', async () => {
  const { world, working } = await fullWorld();
  world.pause(working[0] ?? '', later(NOW, 6 * MINUTE), { limit_reset: later(NOW, 5 * MINUTE) });
  await world.tick();
  expect(world.statesOf([await world.start()])).toEqual(['queued']);
  expect(world.launched).toHaveLength(3);
});

it('only a pass over the queue changes the shown reasons', async () => {
  const { world, working } = await fullWorld();
  world.finish(...working);
  await world.tick();
  world.computer.diskFull = true;
  const waiting = [await world.start()];
  expect(world.statesOf(waiting)).toEqual(['queued']);
  expect(world.shownHolds()).toEqual([]);
  await world.tick();
  expect(world.shownHolds()).toEqual([['disk_full', null, null]]);

  world.computer.diskFull = false;
  waiting.push(await world.start());
  expect(world.shownHolds()).toEqual([['disk_full', null, null]]);
  await world.tick();
  expect(world.shownHolds()).toEqual([]);
  expect(world.statesOf(waiting)).toEqual(['running', 'running']);
});

it('a queued run waits when the time of a paused run comes during a round', async () => {
  const { world, working } = await fullWorld();
  const waiting = await world.start();
  for (const id of working) world.pause(id, later(NOW, 6 * MINUTE), { limit_reset: later(NOW, 5 * MINUTE) });
  await world.tick(6 * MINUTE);
  expect(world.statesOf([waiting])).toEqual(['queued']);
  expect(world.shownHolds()).toEqual([['usage_limit', 'codex', null]]);
  world.goOn(...working);
  await world.tick(1000);
  expect(world.statesOf([...working, waiting])).toEqual([...repeated('running', 3), 'queued']);
});

it('the runs of a provider keep their order when its limit ends during a pass', async () => {
  const { world, working } = await fullWorld();
  const waiting = await world.startMany(2);
  world.useUp('codex', later(NOW, HOUR));
  world.finish(working[0] ?? '');
  world.passed = HOUR + 59_000;
  world.computer.during = (call) => {
    if (call === 'checkFreeSpace') world.passed += 1000;
  };
  await world.tick();
  expect(world.statesOf(waiting)).toEqual(['queued', 'queued']);
  await world.tick();
  expect(world.statesOf(waiting)).toEqual(['running', 'queued']);
});

it('a paused run that fails to continue lets the queue go on', async () => {
  const { world, working } = await fullWorld();
  const waiting = await world.start();
  const problem = { kind: 'retrying', error: 'Podman refused' } as const;
  world.pause(working[0] ?? '', later(NOW, 7 * MINUTE), { failed_resumes: 1, problem });
  await world.tick(6 * MINUTE);
  expect(world.statesOf([working[0] ?? '', waiting])).toEqual(['paused_limit', 'running']);
});

it.each([false, true])('a new run does not overtake a paused run between two rounds: %s', async (resumed) => {
  const { world, working } = await fullWorld();
  for (const id of working) world.pause(id, later(NOW, 6 * MINUTE), { limit_reset: later(NOW, 5 * MINUTE) });
  await world.tick();
  world.passed = 6 * MINUTE;
  if (resumed) world.goOn(...working);
  const waiting = await world.start();
  expect(world.statesOf([waiting])).toEqual(['queued']);
  if (!resumed) world.goOn(...working);
  await world.tick();
  expect(world.statesOf([...working, waiting])).toEqual([...repeated('running', 3), 'queued']);
});

it('every reason that applies is shown once', async () => {
  const { world, working } = await fullWorld();
  const waiting = [await world.start(), await world.start(OTHER), await world.start(), await world.start(OTHER)];
  world.finish(working[0] ?? '');
  world.computer.diskFull = true;
  world.computer.imageMissing = true;
  world.useUp('codex', later(NOW, HOUR));
  world.useUp('claude', later(NOW, HOUR));
  await world.tick();
  const reset = later(NOW, 61 * MINUTE);
  expect(world.statesOf(waiting)).toEqual(repeated('queued', 4));
  expect(world.shownHolds()).toEqual([
    ['disk_full', null, null],
    ['image_missing', null, null],
    ['usage_limit', 'codex', reset],
    ['usage_limit', 'claude', reset],
  ]);
});

it.each(['diskFull', 'imageMissing', 'usage limit'] as const)(
  'a held queue asks the computer as often for many runs as for one: %s',
  async (problem) => {
    const { world, working } = await fullWorld();
    const { asked } = world.computer;
    await world.start();
    world.finish(working[0] ?? '');
    if (problem === 'usage limit') world.useUp('codex', later(NOW, HOUR));
    else world.computer[problem] = true;
    await world.tick();
    asked.length = 0;
    await world.tick();
    const forOne = [...asked];
    const waiting = await world.startMany(5);
    asked.length = 0;
    await world.tick();
    expect(forOne).toEqual(['isAvailable', 'checkFreeSpace', 'serverDisk', 'hasImage']);
    expect(asked).toEqual(forOne);
    expect(world.statesOf(waiting)).toEqual(repeated('queued', 5));
  },
);

it.each([
  ['checkFreeSpace', 'disk_unchecked', 'The free disk space could not be checked: not allowed'],
  ['serverDisk', 'disk_unchecked', 'The free disk space could not be checked: not allowed'],
  ['hasImage', 'image_unchecked', 'Podman could not check whether the session image test-image exists'],
] as const)('a check that fails holds the queue without naming a wrong reason: %s', async (broken, kind, message) => {
  const { world, working } = await fullWorld();
  world.finish(...working);
  await world.tick();
  world.computer.during = (call) => (call === broken ? notAllowed() : undefined);
  const waiting = await world.startMany(2);
  await world.tick();
  expect(world.statesOf(waiting)).toEqual(['queued', 'queued']);
  expect(world.queue.queueHolds(ID)).toEqual([{ kind, provider: null, message, until: null }]);
  world.computer.during = () => undefined;
  await world.tick();
  expect(world.statesOf(waiting)).toEqual(['running', 'running']);
  expect(world.shownHolds()).toEqual([]);
});

it('a disk of the server that cannot be read holds the queue and shows why', async () => {
  const { world, working } = await fullWorld();
  const waiting = await world.start();
  world.finish(...working);
  world.computer.during = (call) => (call === 'serverDisk' ? lostDisk() : undefined);
  await world.tick();
  expect(world.statesOf([waiting])).toEqual(['queued']);
  const message = expect.stringContaining('The free disk space could not be checked: ENOENT') as string;
  expect(world.queue.queueHolds(ID)).toEqual([{ kind: 'disk_unchecked', provider: null, message, until: null }]);

  world.computer.during = () => undefined;
  await world.tick();
  expect(world.statesOf([waiting])).toEqual(['running']);
});

it('a new run waits in the queue when the disk of the server cannot be read', async () => {
  const world = new RunWorld();
  world.computer.during = (call) => (call === 'serverDisk' ? lostDisk() : undefined);
  const waiting = await world.start();
  expect(world.statesOf([waiting])).toEqual(['queued']);
  expect(world.launched).toEqual([]);
});

it('a run fails with the reason when the disk of the server is lost just before its start', async () => {
  const { world, working } = await fullWorld();
  const waiting = await world.start();
  world.finish(...working);
  let looks = 0;
  world.computer.during = (call) => (call === 'serverDisk' && ++looks === 2 ? lostDisk() : undefined);
  await world.tick();
  expect(world.runs.getRun(waiting)).toMatchObject({
    state: 'failed',
    failure: { kind: 'launch_failed', error: expect.stringContaining('ENOENT') as string },
  });
  expect(world.runs.stepSessions(waiting)).toEqual([]);
});

it.each([
  ['unchecked', 'full', ['disk_unchecked', 'disk_full']],
  ['full', 'unchecked', ['disk_full', 'disk_unchecked']],
  ['full', 'full', ['disk_full']],
])('the disk problems of both folders are shown together: %s, %s', async (node, server, kinds) => {
  const { world, working } = await fullWorld();
  await world.start();
  world.finish(working[0] ?? '');
  const fail = (problem: string, place: string) => {
    throw problem === 'full' ? new DiskFullError(`problem at ${place}`) : new ExecutorFailedError(`problem at ${place}`);
  };
  world.computer.during = (call) => {
    if (call === 'checkFreeSpace') fail(node, 'node');
    if (call === 'serverDisk') fail(server, 'server');
  };
  await world.tick();
  const shown = world.queue.queueHolds(ID).map(({ kind, message }) => [kind, message.split(' at ').at(-1)]);
  expect(shown).toEqual(kinds.map((kind, index) => [kind, ['node', 'server'][index]]));
});

it('limits are read only when a queued run could start', async () => {
  const { world, working } = await fullWorld();
  const waiting = await world.start();
  world.limitReads = 0;
  await world.tick();
  world.finish(working[0] ?? '');
  world.computer.available = false;
  await world.tick();
  expect(world.limitReads).toBe(0);
  world.computer.available = true;
  await world.tick();
  expect(world.statesOf([waiting])).toEqual(['running']);
  expect(world.limitReads).toBe(1);
});

it('no problem is shown once the last place is taken', async () => {
  const { world, working } = await fullWorld();
  const waiting = [await world.start(OTHER), await world.start()];
  world.useUp('claude', later(NOW, HOUR));
  world.finish(working[0] ?? '');
  await world.tick();
  expect(world.statesOf(waiting)).toEqual(['queued', 'running']);
  expect(world.shownHolds()).toEqual([]);
  expect(world.queue.heldRuns(ID)).toEqual(new Map());
});

it('a pause that is saved but not carried out holds the queue', async () => {
  const { world, working } = await fullWorld();
  const waiting = await world.start();
  const nextTry = later(NOW, HOUR);
  const step = world.step(working[0] ?? '');
  const ending = create(Ending, { state: 'paused_limit', paused: { resume_at: nextTry } });
  new SqliteActionRepository(world.stored.database).saveEnding(step.id, 'container', ending, NOW);
  world.changeStep(working[0] ?? '', { recovery: { ...step.recovery, next_limit_try: nextTry } });
  world.finish(working[1] ?? '');
  await world.tick();
  expect(world.step(working[0] ?? '')).toMatchObject({ state: 'running', ending: true });
  expect(world.statesOf([working[1] ?? '', waiting])).toEqual(['completed', 'queued']);
});

it('only the runs that a hold keeps waiting are named while places are free', async () => {
  const { world, working } = await fullWorld();
  const held = await world.start();
  world.useUp('codex', later(NOW, 3 * HOUR));
  await world.tick(1000);
  expect(world.queue.heldRuns(ID)).toEqual(new Map());
  world.finish(working[0] ?? '');
  const other = await world.start(OTHER);
  await world.tick(1000);
  const [hold] = world.queue.queueHolds(ID);
  expect(hold?.until).toBe(later(NOW, 181 * MINUTE));
  expect(world.queue.heldRuns(ID)).toEqual(new Map([[held, hold]]));
  expect(world.statesOf([other])).not.toEqual(['queued']);
});

it('another provider goes on', async () => {
  const world = new RunWorld();
  world.providers = new Set(['codex', 'claude']);
  world.signInHold.of = (provider) => (provider === 'codex' ? SIGNED_OUT : null);
  const held = await world.start();
  const other = await world.start(OTHER);
  await world.tick();
  expect(world.statesOf([held, other])).toEqual(['queued', 'running']);
  expect(world.shownHolds()).toEqual([['signed_out', 'codex', null]]);
});

it('a sign out and a usage limit are shown together', async () => {
  const world = new RunWorld();
  world.useUp('codex', later(NOW, HOUR));
  world.signInHold.of = () => SIGNED_OUT;
  await world.start();
  await world.tick();
  expect(world.shownHolds()).toEqual([
    ['usage_limit', 'codex', later(NOW, 61 * MINUTE)],
    ['signed_out', 'codex', null],
  ]);
});

it('a new run of a signed out provider waits at once', async () => {
  const world = new RunWorld();
  const asked: unknown[] = [];
  world.signInHold.of = (...question) => {
    asked.push(question);
    return SIGNED_OUT;
  };
  expect(world.statesOf([await world.start()])).toEqual(['queued']);
  expect(asked).toEqual([['codex', null]]);
});

it('a signed out queue asks the computer once for all its runs', async () => {
  const world = new RunWorld();
  world.signInHold.of = () => SIGNED_OUT;
  const waiting = await world.startMany(3);
  world.computer.asked.length = 0;
  await world.tick();
  expect(world.computer.asked.filter((call) => call === 'hasImage')).toHaveLength(1);
  expect(world.statesOf(waiting)).toEqual(repeated('queued', 3));
});

it('the sign out is shown next to a problem of the computer', async () => {
  const world = new RunWorld();
  const asked: (string | null)[] = [];
  world.signInHold.of = (_, sessionId) => {
    asked.push(sessionId);
    return SIGNED_OUT;
  };
  await world.start();
  world.computer.diskFull = true;
  asked.length = 0;
  await world.tick();
  expect(asked).toEqual([null]);
  expect(world.shownHolds()).toEqual([
    ['disk_full', null, null],
    ['signed_out', 'codex', null],
  ]);
  world.computer.diskFull = false;
  await world.tick();
  expect(asked[1]).not.toBeNull();
  expect(world.shownHolds()).toEqual([['signed_out', 'codex', null]]);
});

it('an overload is not shown next to another reason', async () => {
  const world = new RunWorld();
  world.signInHold.of = () => create(QueueHold, { kind: 'overloaded', provider: 'codex', message: 'Overloaded' });
  await world.start();
  await world.tick();
  expect(world.shownHolds()).toEqual([['overloaded', 'codex', null]]);
  world.computer.diskFull = true;
  await world.tick();
  expect(world.shownHolds()).toEqual([['disk_full', null, null]]);
});

it('a sign in shown during a pass lets no newer run go before an older one', async () => {
  const world = new RunWorld();
  let signedOut = true;
  world.signInHold.of = () => {
    const answer = signedOut ? SIGNED_OUT : null;
    signedOut = false;
    return answer;
  };
  const waiting = [await world.start()];
  signedOut = true;
  waiting.push(await world.start(), await world.start());
  await world.tick();
  expect(world.statesOf(waiting)).toEqual(repeated('queued', 3));
  await world.tick();
  expect(world.statesOf(waiting)).toEqual(repeated('running', 3));
});

it('the computer is asked again after each start of a pass', async () => {
  const { world, working } = await fullWorld();
  const waiting = await world.startMany(2);
  world.finish(...working);
  world.computer.during = (call) => {
    if (call === 'start') world.computer.diskFull = true;
  };
  await world.tick();
  expect(world.statesOf(waiting)).toEqual(['running', 'queued']);
  expect(world.shownHolds()).toEqual([['disk_full', null, null]]);
});
