import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { NodeUnavailableError } from '../core/errors.ts';
import { NoSuchContainerError } from '../core/executor.ts';
import { podmanOnPath } from '../test/podmanProgram.ts';
import { startedNode } from '../test/realExecutor.ts';
import { idOf } from '../test/samples.ts';
import { NodeExecutors } from './nodeExecutors.ts';

const [NODE, SESSION, ATTEMPT] = [idOf(1), idOf(2), idOf(3)];
const PLACE = { kind: 'session', id: SESSION } as const;
const QUESTION = { provider: 'claude', image: 'image', hosts: ['api.example'], command: ['claude', '--ask'], input_lines: [] };
const CEILING = { cpus: 2, memory_bytes: 4096 * 1024 * 1024 };
const ORDER = {
  attempt: ATTEMPT,
  owner: PLACE,
  workspace: PLACE,
  image: 'image',
  command: ['claude', '-p'],
  provider: 'claude',
  hosts: ['api.example'],
  needs_graphics: false,
};

async function nodeWithPodman(executors?: NodeExecutors) {
  const podman = podmanOnPath({ session: SESSION, node: NODE, attempt: ATTEMPT });
  const node = await startedNode(NODE, executors);
  return { podman, ...node };
}

const removals = (calls: string[]): string[] => calls.filter((call) => /^rm .*label=nightdokk\.egress=/.test(call));

it('creates a container with the id of its attempt, and starts it only when asked', async () => {
  const { podman, containers, files, data } = await nodeWithPodman();
  await files.createFolders(SESSION);
  mkdirSync(path.join(data, 'sessions', SESSION, 'workspace'), { recursive: true });
  const id = await containers.create(ORDER);
  expect(id).toBe('agent');
  const created = podman.calls();
  expect(created.at(-1)).toContain(`--label nightdokk.attempt_id=${ATTEMPT}`);
  expect(created.at(-1)).toMatch(/-- image claude -p$/);
  expect(created).not.toContain('start -- agent');
  await containers.start(id);
  expect(podman.calls().at(-1)).toBe('start -- agent');
});

it('tells everything about its containers', async () => {
  const { containers } = await nodeWithPodman();
  const agent = { id: 'agent', attempt: ATTEMPT, session: SESSION, running: false };
  await expect(containers.list()).resolves.toEqual([{ ...agent, started: true, network_open: false, exit_code: 3 }]);
  await expect(containers.inspect('agent')).resolves.toMatchObject({ ...agent, started: false });
  await expect(containers.releaseNetwork('agent')).resolves.toEqual({ hosts: [{ host: 'evil.example', count: 2 }], more_hosts: 1 });
});

it('passes on every request about one container', async () => {
  const { podman, containers } = await nodeWithPodman();
  await containers.stop('agent');
  expect(podman.calls().some((call) => /^stop .*-- agent$/.test(call))).toBe(true);
  await containers.remove('agent');
  expect(podman.calls()).toContain('rm --ignore -- agent');
  await containers.discard('agent');
  expect(podman.calls()).toContain('rm --force --time 0 --ignore -- agent');
  await containers.removeAbandonedNetworks();
  expect(podman.calls().some((call) => call.startsWith('network ls'))).toBe(true);
});

it('tells a container that is gone from a Podman that does not respond', async () => {
  const { podman, containers, node } = await nodeWithPodman();
  await expect(containers.start('gone')).rejects.toBeInstanceOf(NoSuchContainerError);
  await expect(node.isAvailable()).resolves.toBe(true);
  podman.turnOff();
  await expect(containers.start('agent')).rejects.toBeInstanceOf(NodeUnavailableError);
  await expect(containers.list()).rejects.toBeInstanceOf(NodeUnavailableError);
  await expect(containers.load()).rejects.toBeInstanceOf(NodeUnavailableError);
  await expect(containers.ceiling()).resolves.toEqual(CEILING);
  await expect(node.isAvailable()).resolves.toBe(false);
  await expect(node.isImageOld('localhost/built:dev', 'source=two')).resolves.toBe(false);
});

it('keeps requests away from Podman until the node is recovered', async () => {
  const recovered = new Set<string>();
  const executors = new NodeExecutors((nodeId) => recovered.has(nodeId));
  const { podman, containers, node } = await nodeWithPodman(executors);
  const refused = [
    () => containers.create(ORDER),
    () => containers.start('agent'),
    () => containers.stop('agent'),
    () => containers.remove('agent'),
    () => containers.discard('agent'),
    () => containers.releaseNetwork('agent'),
    () => containers.removeAbandonedNetworks(),
    () => containers.inspect('agent'),
    () => containers.list(),
    () => containers.load(),
    () => node.hasImage('image'),
    () => node.checkFreeSpace(),
    () => node.askLimits(QUESTION)[Symbol.asyncIterator]().next(),
  ];
  for (const ask of refused) await expect(ask()).rejects.toBeInstanceOf(NodeUnavailableError);
  await expect(node.isAvailable()).resolves.toBe(false);
  await expect(containers.ceiling()).resolves.toEqual(CEILING);
  expect(podman.calls()).toEqual([]);
  await expect(node.isImageOld('localhost/built:dev', 'source=two')).resolves.toBe(true);
  await expect(node.workspaceProblem('codex', PLACE)).resolves.toBeNull();
  await expect(executors.beforeRecovery(NODE).containers.list()).resolves.toHaveLength(1);

  recovered.add(NODE);
  await expect(containers.list()).resolves.toHaveLength(1);
});

it('answers questions about the node', async () => {
  const { node, containers, data } = await nodeWithPodman();
  await expect(node.hasImage('localhost/built:dev')).resolves.toBe(true);
  await expect(node.hasImage('localhost/gone:dev')).resolves.toBe(false);
  expect(await node.checkFreeSpace()).toBeGreaterThan(0);
  await expect(node.signInMark('codex')).resolves.toBeNull();
  mkdirSync(path.join(data, 'sign-ins'));
  writeFileSync(path.join(data, 'sign-ins', 'codex'), ' second \n');
  await expect(node.signInMark('codex')).resolves.toBe('second');
  await expect(node.signInMark('../executor.lock')).rejects.toThrow('no provider');
  const hooks = path.join(data, 'sessions', SESSION, 'workspace', '.agents');
  mkdirSync(hooks, { recursive: true });
  writeFileSync(path.join(hooks, 'hooks.json'), '{}');
  await expect(node.workspaceProblem('antigravity', PLACE)).resolves.toContain('.agents/hooks.json');
  await expect(containers.load()).resolves.toEqual([
    { container: 'agent', session: SESSION, cpu_micros: 2, taken_micros: 5, memory_bytes: 4096 },
  ]);
  await expect(node.isImageOld('localhost/built:dev', 'source=one')).resolves.toBe(false);
  await expect(node.isImageOld('localhost/built:dev', 'source=two')).resolves.toBe(true);
});

it('reads the whole answer about the limits, and then removes the network', async () => {
  const { podman, node } = await nodeWithPodman();
  const lines: string[] = [];
  for await (const line of node.askLimits(QUESTION)) lines.push(line);
  expect(lines).toEqual(['one\n', 'two\n', 'three\n']);
  expect(removals(podman.calls())).toHaveLength(1);
});

it('removes the network of a question about the limits before it says that the question has ended', async () => {
  const { podman, node } = await nodeWithPodman();
  podman.keepSilent();
  const begun = Date.now();
  for await (const line of node.askLimits(QUESTION)) if (line === 'two\n') break;
  expect(removals(podman.calls())).toHaveLength(1);

  const stop = new AbortController();
  const cancelAtTwo = async (): Promise<void> => {
    for await (const line of node.askLimits(QUESTION, stop.signal)) if (line === 'two\n') stop.abort();
  };
  await expect(cancelAtTwo()).rejects.toThrow('aborted');
  expect(removals(podman.calls())).toHaveLength(2);
  expect(Date.now() - begun).toBeLessThan(15_000);

  await expect(cancelAtTwo()).rejects.toThrow('aborted');
  expect(removals(podman.calls())).toHaveLength(2);
});

it('starts no program for a question with input that is cancelled before', async () => {
  const { podman, node } = await nodeWithPodman();
  podman.keepSilent();
  const stop = new AbortController();
  const lines = node.askLimits({ ...QUESTION, input_lines: ['limits?'] }, stop.signal)[Symbol.asyncIterator]();
  const first = lines.next();
  stop.abort();
  await expect(first).rejects.toThrow('aborted');
  expect(podman.calls().filter((call) => call.startsWith('run '))).toEqual([]);
  expect(removals(podman.calls())).toHaveLength(1);
});

it('tells that the network of a question stays, also after an answer or an early cancel', async () => {
  const { podman, node } = await nodeWithPodman();
  podman.refuseRemovals();
  const askAndLeave = async (): Promise<void> => {
    for await (const line of node.askLimits(QUESTION)) if (line === 'two\n') break;
  };
  await expect(askAndLeave()).rejects.toThrow('rm is unhappy');
  const stop = new AbortController();
  const cancelledEarly = node.askLimits(QUESTION, stop.signal)[Symbol.asyncIterator]().next();
  stop.abort();
  await expect(cancelledEarly).rejects.toThrow('rm is unhappy');
});

it('removes the network of an open question when the server stops the executor', async () => {
  const { podman, node, stop } = await nodeWithPodman();
  podman.keepSilent();
  const question = node.askLimits(QUESTION)[Symbol.asyncIterator]();
  await expect(question.next()).resolves.toMatchObject({ value: 'one\n' });
  await stop();
  expect(removals(podman.calls())).toHaveLength(1);
  await expect(node.isAvailable()).resolves.toBe(false);
  await expect(node.isImageOld('localhost/built:dev', 'source=two')).resolves.toBe(false);
});
