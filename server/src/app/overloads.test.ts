import { expect, it } from 'vitest';
import { later, millisecondsBetween } from '../core/time.ts';
import { HOUR, MINUTE, SECOND } from '../test/limitWorld.ts';
import { LineWorld } from '../test/lineWorld.ts';
import { OTHER, repeated } from '../test/runWorld.ts';

class Overloads extends LineWorld {
  async overload(...runIds: readonly string[]): Promise<void> {
    await this.printAll(runIds, 'id', 'overloaded');
  }

  async finish(...runIds: readonly string[]): Promise<void> {
    await this.printAll(runIds, 'done');
  }
}

const aLine = (): Promise<Overloads> => new Overloads().open(4);

async function overloaded(): Promise<Overloads> {
  const line = await aLine();
  await line.overload(...line.working);
  return line;
}

function expectSomeOf(line: Overloads, count: number): void {
  expect(line.running).toHaveLength(count);
  expect(line.working).toEqual(expect.arrayContaining(line.running));
}

it('after an overload nothing starts for two minutes, and then fewer runs at once', async () => {
  const line = await overloaded();
  await line.after(SECOND);
  expect(line.holds).toEqual([['overloaded', 'codex', later(line.began, 2 * MINUTE)]]);
  expect(line.messages).toEqual(['After an overload of codex, fewer runs start at once']);
  await line.after(118 * SECOND);
  expect(line.running).toEqual([]);
  await line.after(SECOND);
  expectSomeOf(line, 2);
});

it('an agent that worked before the overload counts as starting again', async () => {
  const line = await aLine();
  await line.work(...line.working);
  await line.printAll(line.working, 'id', 'tool', 'overloaded');
  await line.after(2 * MINUTE);
  expect(line.running).toHaveLength(2);
});

it('each later overload takes one more place, but never the last', async () => {
  const line = await overloaded();
  for (let round = 0; round < 3; round += 1) {
    await line.after(15 * MINUTE);
    await line.overload(...line.running);
  }
  await line.after(15 * MINUTE);
  expect(line.running).toHaveLength(1);
  await line.after(HOUR);
  expect(line.running).toHaveLength(1);
});

it('a run that works makes room for the next one', async () => {
  const line = await overloaded();
  await line.after(2 * MINUTE);
  const [first = '', second = ''] = line.running;
  await line.work(first);
  await line.after(SECOND);
  expect(line.running).toEqual(line.working);
  await line.finish(first);
  await line.after(SECOND);
  expect(line.statesOf(line.queued)).toEqual(repeated('queued', 4));
  await line.finish(second);
  await line.after(SECOND);
  expect(line.statesOf(line.queued)).toEqual(['running', 'running', 'queued', 'queued']);
});

it('after two starts that work all places start at once again', async () => {
  const line = await overloaded();
  await line.after(2 * MINUTE);
  await line.work(...line.running);
  await line.after(SECOND);
  await line.finish(...line.working);
  await line.after(SECOND);
  expect(line.running).toEqual(line.queued.slice(0, 3));
});

it('an old agent takes no place after every place is back', async () => {
  const line = await aLine();
  const [first = '', second = '', old = ''] = line.working;
  await line.work(old);
  await line.overload(first, second);
  await line.after(2 * MINUTE);
  await line.work(first, second);
  await line.print(old, 'id', 'tool', 'overloaded');
  await line.finish(first, second);
  await line.after(2 * MINUTE);
  expect(line.running).toEqual([old, ...line.queued.slice(0, 2)]);
});

it('an overload just before the agent starts keeps the paused run waiting', async () => {
  const line = await aLine();
  const [paused = '', other = '', atWork = ''] = line.working;
  await line.work(atWork);
  await line.overload(paused);
  const { podman } = line.inner.world;
  const { pause } = podman;
  podman.pause = async (label) => {
    if (label === 'create') {
      podman.pause = pause;
      await line.overload(other);
    }
    return 'works';
  };
  await line.after(2 * MINUTE);
  expect(line.step(paused)).toMatchObject({ state: 'paused_limit', recovery: { problem: { kind: 'overloaded' } } });
  expect(line.running).toEqual([atWork]);
  await line.after(2 * MINUTE);
  expect(line.running).toEqual(line.working);
});

it('an overload while the limit is known to be used up takes no place', async () => {
  const line = await aLine();
  line.useUp('codex', 3);
  await line.overload(...line.working);
  await line.after(3 * HOUR + MINUTE);
  expect(line.running).toEqual(line.working);
});

it('an old number does not turn an overload into a used up limit', async () => {
  const line = await aLine();
  line.useUp('codex', 100);
  await line.work(...line.working);
  await line.after(2 * HOUR + SECOND);
  await line.printAll(line.working, 'id', 'tool', 'overloaded');
  await line.after(2 * MINUTE);
  expect(line.running).toHaveLength(2);
});

it('an overloaded session tries after two, five and then every fifteen minutes', async () => {
  const line = await aLine();
  const [run = '', ...others] = line.working;
  await line.work(...others);
  for (const minutes of [2, 5, 15, 15]) {
    await line.overload(run);
    const resumeAt = line.step(run).paused_limit?.resume_at ?? line.began;
    expect(millisecondsBetween(line.inner.world.now, resumeAt)).toBe(minutes * MINUTE);
    await line.after(minutes * MINUTE);
    expect(line.statesOf([run])).toEqual(['running']);
  }
});

it('a run that is refused every time does not hold the queue', async () => {
  const line = await aLine();
  const [refused = '', ...others] = line.working;
  await line.finish(...others);
  for (const minutes of [2, 5]) {
    await line.overload(refused);
    await line.after(minutes * MINUTE);
    await line.work(...line.running.filter((id) => id !== refused && line.step(id).open_tool_calls === 0));
  }
  await line.overload(refused);
  await line.after(2 * MINUTE);
  expect(line.statesOf([refused])).toEqual(['paused_limit']);
  expect(line.statesOf(line.queued)).toEqual(['running', 'running', 'queued', 'queued']);
});

it('a due paused run starts before a queued one', async () => {
  const line = await overloaded();
  line.pass(2 * MINUTE);
  await line.tickQueue();
  expect(line.running).toEqual([]);
  await line.after(0);
  expectSomeOf(line, 2);
});

it('an overload is remembered after a restart', async () => {
  const line = await overloaded();
  line.build();
  await line.after(119 * SECOND);
  expect(line.running).toEqual([]);
  await line.after(SECOND);
  expectSomeOf(line, 2);
});

it('the queue names no overload next to another problem', async () => {
  const line = await overloaded();
  line.isDiskFull = true;
  await line.after(SECOND);
  expect(line.holds).toEqual([['disk_full', null, null]]);
  line.isDiskFull = false;
  await line.after(SECOND);
  expect(line.holds).toEqual([['overloaded', 'codex', later(line.began, 2 * MINUTE)]]);
});

it('an overload right after a reset is not shown as a usage limit', async () => {
  const line = await aLine();
  await line.printAll(line.working, 'id', 'quota');
  await line.after(6 * MINUTE);
  await line.overload(...line.running);
  await line.after(2 * MINUTE);
  expect(line.running).not.toEqual([]);
  expect(line.holds).toEqual([['overloaded', 'codex', null]]);
});

it('another provider is not held', async () => {
  const line = await overloaded();
  const other = await line.add(OTHER);
  await line.after(SECOND);
  expect(line.statesOf([other])).toEqual(['running']);
});

it('a new run waits at once', async () => {
  const line = await aLine();
  const [first = ''] = line.working;
  await line.cancelRuns(...line.queued);
  await line.overload(first);
  await line.tickQueue();
  await line.cancelRuns(first);
  expect(line.statesOf([await line.add()])).toEqual(['queued']);
});

it('a single session that you start never waits', async () => {
  const line = await overloaded();
  expect((await line.start()).state).toBe('running');
});

it('the reason names the overload and the next try', async () => {
  const line = await overloaded();
  await line.after(2 * MINUTE);
  const [held = ''] = line.working.filter((id) => !line.running.includes(id));
  const due = later(line.began, 2 * MINUTE);
  expect(line.shown(held).reason).toEqual({ kind: 'overloaded', provider: 'codex', resume_at: due });
});

it('a used up limit that becomes known moves the next try to its reset', async () => {
  const line = await aLine();
  const [run = ''] = line.working;
  await line.overload(run);
  line.useUp('codex', 3);
  await line.after(SECOND);
  expect(line.step(run)).toMatchObject({
    paused_limit: { resume_at: later(line.began, 3 * HOUR + MINUTE) },
    recovery: { problem: null, overloads: 0 },
  });
});

it('an unknown reset lets no new run start while the hourly tries hit the limit', async () => {
  const line = await new Overloads().open(0);
  await line.printAll(line.working, 'id', 'unknown reset');
  await line.tickQueue();
  const waiting = await line.add();
  await line.tickQueue();
  for (const hour of [1, 2, 3]) {
    expect(line.holds).toEqual([['usage_limit', 'codex', later(line.began, hour * HOUR + MINUTE)]]);
    await line.after(59 * MINUTE);
    expect(line.statesOf(line.working)).toEqual(repeated('paused_limit', 3));
    await line.after(MINUTE);
    expect(line.statesOf([...line.working, waiting])).toEqual([...repeated('running', 3), 'queued']);
    await line.printAll(line.working, 'unknown reset');
    await line.tickQueue();
  }
  await line.after(HOUR);
  await line.print(line.working[0] ?? '', 'progress', 'done');
  await line.tickQueue();
  expect(line.statesOf([waiting])).toEqual(['queued']);
  await line.after(MINUTE);
  expect(line.statesOf([waiting])).toEqual(['running']);
});
