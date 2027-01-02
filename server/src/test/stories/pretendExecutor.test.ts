import { expect, it } from 'vitest';
import type { ContainerOrder, ContainerPort, Place } from '../../core/executor.ts';
import { ID, idOf } from '../samples.ts';
import { PretendExecutor } from './pretendExecutor.ts';
import { PretendClock } from './pretendParts.ts';

const SESSION: Place = { kind: 'session', id: ID };
const ORDER: ContainerOrder = {
  attempt: idOf(2),
  owner: SESSION,
  workspace: SESSION,
  image: 'image',
  command: ['provider', 'prompt'],
  provider: 'claude',
  hosts: [],
  needs_graphics: false,
};
const BRANCH = { project: { id: ID, folder: 'owner' as const }, workspace: SESSION, branch: 'nightdokk/1' };
const CONTAINER = 'container-1';

const states = async (containers: ContainerPort): Promise<unknown[]> =>
  (await containers.list()).map(({ id, started, running, exit_code }) => ({ id, started, running, exit_code }));

async function startedAgent() {
  const executor = new PretendExecutor('/home', new PretendClock());
  const { containers, workspaces, node } = executor.of();
  await workspaces.clone({ ...BRANCH, worktree: null });
  await containers.create(ORDER);
  await containers.start(CONTAINER);
  return { executor, containers, workspaces, node };
}

async function readAll(containers: ContainerPort, after: number, follow = true, signal?: AbortSignal): Promise<string[]> {
  const lines: string[] = [];
  for await (const line of containers.readLines({ container: CONTAINER, after, follow, max_bytes: null }, signal)) lines.push(line);
  return lines;
}

it('the lines of an agent come after the offset, until it exits', async () => {
  const { executor, containers } = await startedAgent();
  executor.containers.says(CONTAINER, ['one', 'two']);
  expect(await readAll(containers, 1, false)).toEqual(['two\n']);
  const followed = readAll(containers, 1);
  executor.containers.says(CONTAINER, ['three']);
  executor.containers.exits(CONTAINER, 3);
  expect(await followed).toEqual(['two\n', 'three\n']);
  expect(await states(containers)).toEqual([{ id: CONTAINER, started: true, running: false, exit_code: 3 }]);
});

it('a reader ends when it is stopped, and fails when Podman goes away', async () => {
  const { executor, containers } = await startedAgent();
  const stop = new AbortController();
  const stopped = readAll(containers, 0, true, stop.signal);
  const cutOff = readAll(containers, 0);
  stop.abort();
  expect(await stopped).toEqual([]);
  executor.requests.isGone = true;
  await expect(cutOff).rejects.toThrow('Cannot connect to Podman');
});

it('a start without an answer did its work, and a refused one did not', async () => {
  const executor = new PretendExecutor('/home', new PretendClock());
  const { containers } = executor.of();
  await containers.create(ORDER);
  executor.requests.nextGets('start', 'refused');
  await expect(containers.start(CONTAINER)).rejects.toThrow('Podman refused: start');
  expect(await states(containers)).toEqual([{ id: CONTAINER, started: false, running: false, exit_code: 0 }]);
  executor.requests.nextGets('start', 'no answer');
  await expect(containers.start(CONTAINER)).rejects.toThrow('Podman did not finish in time');
  expect(await states(containers)).toEqual([{ id: CONTAINER, started: true, running: true, exit_code: null }]);
  await expect(containers.start(CONTAINER)).rejects.toThrow('started twice');
});

it('a held request is sent, and does nothing before it is let go', async () => {
  const { executor, containers } = await startedAgent();
  executor.requests.takeSent();
  executor.requests.hold('stop');
  const stopping = containers.stop(CONTAINER);
  expect(executor.requests.takeSent()).toEqual([{ stop: CONTAINER }]);
  expect(await states(containers)).toMatchObject([{ running: true }]);
  expect(executor.requests.isSettled).toBe(false);
  executor.requests.letGo('stop');
  await stopping;
  expect(await states(containers)).toMatchObject([{ running: false, exit_code: 137 }]);
  expect(executor.requests.isSettled).toBe(true);
});

it('without Podman every request fails, and an agent still exits', async () => {
  const { executor, containers, node } = await startedAgent();
  executor.requests.isGone = true;
  expect([await node.isAvailable(), await node.hasImage('image')]).toEqual([false, null]);
  await expect(containers.list()).rejects.toThrow('Cannot connect to Podman');
  await expect(containers.stop(CONTAINER)).rejects.toThrow('Cannot connect to Podman');
  executor.containers.exits(CONTAINER, 0);
  executor.requests.isGone = false;
  expect(await states(containers)).toMatchObject([{ running: false, exit_code: 0 }]);
  expect(() => executor.containers.says(CONTAINER, ['late'])).toThrow('does not run');
});

it('a fetch brings each commit of an agent once', async () => {
  const { executor, workspaces } = await startedAgent();
  const untouched = await workspaces.fetchBranch({ ...BRANCH, checked: null });
  executor.commit(CONTAINER, 'feat: one');
  const first = await workspaces.fetchBranch({ ...BRANCH, checked: null });
  const second = await workspaces.fetchBranch({ ...BRANCH, checked: null });
  expect([untouched.changed, first.changed, second.changed]).toEqual([false, true, false]);
  expect(first.head).not.toBe(untouched.head);
  expect(second.head).toBe(first.head);
  await expect(workspaces.clone({ ...BRANCH, worktree: null })).rejects.toThrow('already exists');
});
