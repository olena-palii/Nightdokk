import { expect, it } from 'vitest';
import { ContainerNotStoppedError, NodeUnavailableError } from '../core/errors.ts';
import type { Outcome } from '../test/orders.ts';
import { aWorld, type SessionWorld } from '../test/sessionWorld.ts';
import { idOf } from '../test/samples.ts';

const BLOCKED = { hosts: [{ host: 'example.com', count: 1 }], more_hosts: 0 };

function answers(world: SessionWorld, label: string, outcomes: Outcome[]): void {
  world.podman.pause = (called) => Promise.resolve(called === label ? (outcomes.shift() ?? 'works') : 'works');
}

it('a reply and a cancel that stop the same container report it once', async () => {
  const world = aWorld('running');
  world.podman.blocked = BLOCKED;
  const both = [world.containers.closeNetwork(world.session, 'c1'), world.containers.closeNetwork(world.session, 'c1')];
  expect(await Promise.all(both)).toEqual([true, true]);
  expect(world.podman.calls).toEqual(['release c1', 'release c1']);
  expect(world.eventKinds()).toEqual(['network_blocked']);
});

it('each container of the session is handled by what it still holds, and no other is touched', async () => {
  const world = aWorld('running');
  const { podman, session } = world;
  podman.add(session.id);
  podman.add(session.id, { started: true });
  podman.add(session.id, { started: true, network_open: false });
  podman.add(idOf(99), { started: true, running: true });
  await world.containers.stopAll(session);
  expect(podman.calls).toEqual(['list', 'stop c1', 'release c1', 'discard c2', 'release c3']);
  podman.calls.length = 0;
  await world.containers.stopAll(session, { ended: 'c4' });
  expect(podman.calls).toEqual(['list', 'release c4']);
});

it('a refused host that cannot be reported does not fail the stop', async () => {
  const world = aWorld('running');
  answers(world, 'release c1', ['refused']);
  await world.containers.stop(world.session, 'c1');
  expect(world.podman.running(world.session.id)).toEqual([]);
  expect(world.log.error.mock.calls.map(([message]) => String(message))).toEqual([
    `The refused hosts of session ${world.session.id} are not reported`,
  ]);
});

const REFUSALS: [Outcome[], typeof NodeUnavailableError | typeof ContainerNotStoppedError | null, number][] = [
  [['refused'], null, 2],
  [['lost'], null, 2],
  [['gone'], NodeUnavailableError, 1],
  [['refused', 'refused'], ContainerNotStoppedError, 2],
  [['refused', 'lost'], NodeUnavailableError, 2],
  [['refused', 'gone'], NodeUnavailableError, 2],
];

it.each(REFUSALS)('a stop that Podman answers with %j is asked at most twice', async (outcomes, error, asked) => {
  const world = aWorld('running');
  answers(world, 'stop c1', [...outcomes]);
  const stop = world.containers.stop(world.session, 'c1');
  if (error === null) await stop;
  else await expect(stop).rejects.toThrow(error);
  if (error === ContainerNotStoppedError) await expect(stop).rejects.toThrow('The container did not stop: stop c1 failed');
  expect(world.podman.calls.filter((call) => call === 'stop c1')).toHaveLength(asked);
});

it('a mistake in our own code is not asked again', async () => {
  const world = aWorld('running');
  world.podman.pause = () => Promise.reject(new TypeError('broken'));
  await expect(world.containers.stopAll(world.session)).rejects.toThrow(TypeError);
  expect(world.podman.calls).toEqual(['list']);
});

it.each([
  ['an agent runs', { running: true, started: true }, true],
  ['the container has ended', { started: true }, false],
])('whether an agent may still run when %s', async (_, fields, expected) => {
  const world = aWorld('waiting_input');
  world.podman.add(world.session.id, fields);
  world.podman.add(idOf(900), { running: true, started: true });
  expect(await world.containers.mayStillRun(world.session)).toBe(expected);
});

it('an agent may still run while Podman does not answer, but a refusal says nothing', async () => {
  const world = aWorld('waiting_input');
  answers(world, 'list', ['cut off']);
  expect(await world.containers.mayStillRun(world.session)).toBe(true);
  answers(world, 'list', ['refused']);
  await expect(world.containers.mayStillRun(world.session)).rejects.toThrow('list failed');
});
