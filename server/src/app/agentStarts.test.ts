import { expect, it, vi } from 'vitest';
import { ExecutorFailedError, NodeTimeoutError, NodeUnavailableError } from '../core/errors.ts';
import { StartRefusedError } from '../core/providers.ts';
import type { Outcome } from '../test/orders.ts';
import { PretendContainers } from '../test/pretendContainers.ts';
import { pretendWaiting } from '../test/pretendWaiting.ts';
import { ID } from '../test/samples.ts';
import { AgentStarts } from './agentStarts.ts';

const place = { kind: 'session', id: ID } as const;
const order = { owner: place, workspace: place, image: 'agent', command: ['work'], provider: 'codex', hosts: [], needs_graphics: false };

function aStart(answers: Record<string, Outcome[]> = {}) {
  const podman = new PretendContainers();
  podman.pause = (label) => Promise.resolve(answers[label]?.shift() ?? 'works');
  const log = { info: vi.fn(), warning: vi.fn(), error: vi.fn() };
  const waiting = pretendWaiting();
  const { pause } = waiting;
  const { containers } = podman.executors().of(ID);
  const start = (mayStart = () => true, beforeStart = () => Promise.resolve(), isWanted = () => true) =>
    new AgentStarts(log, waiting).start({ containers, order, beforeStart, mayStart, isWanted });
  return { podman, log, pause, waiting, start };
}

const ANSWERS: [string, Record<string, Outcome[]>, string, string[]][] = [
  ['every call works', {}, 'c1', ['create', 'start c1']],
  ['the create is lost', { create: ['lost'] }, 'c1', ['create', 'list', 'start c1']],
  ['the create did nothing', { create: ['gone'] }, 'c1', ['create', 'list', 'create', 'start c1']],
  ['the start is lost', { 'start c1': ['lost'] }, 'c1', ['create', 'start c1', 'list']],
  ['the start is cut off', { 'start c1': ['cut off'] }, 'c1', ['create', 'start c1', 'list']],
  ['the start did nothing', { 'start c1': ['gone'] }, 'c2', ['create', 'start c1', 'list', 'discard c1', 'create', 'start c2']],
  [
    'the look after the start fails too',
    { 'start c1': ['gone'], list: ['gone', 'lost'], 'discard c1': ['lost'] },
    'c2',
    ['create', 'start c1', 'list', 'list', 'list', 'discard c1', 'discard c1', 'create', 'start c2'],
  ],
];

it.each(ANSWERS)('one agent runs, and no container is started twice: %s', async (_, answers, expected, calls) => {
  const { podman, start } = aStart(answers);
  expect(await start()).toBe(expected);
  expect(podman.calls).toEqual(calls);
  expect(podman.running(ID)).toEqual([expected]);
  expect([...podman.starts.values()]).toEqual([1]);
});

it('a container whose network is gone after a lost create is replaced and never started', async () => {
  const { podman, start } = aStart({ create: ['lost'] });
  const add = podman.add.bind(podman);
  podman.add = (session, fields) => add(session, { ...fields, network_open: podman.all.size > 0 || podman.calls.includes('discard c1') });
  expect(await start()).toBe('c2');
  expect(podman.calls).toEqual(['create', 'list', 'discard c1', 'create', 'start c2']);
  expect([...podman.all.keys()]).toEqual(['c2']);
});

it('a container of an earlier launch is not taken for the one whose create is lost', async () => {
  const { podman, start } = aStart({ create: ['gone'] });
  podman.add(ID, { attempt: 'an earlier one', started: true });
  expect(await start()).toBe('c2');
});

it('each new container has an attempt of its own, and a repeated create keeps it', async () => {
  const { podman, start } = aStart({ create: ['lost', 'gone'], 'start c1': ['gone'] });
  const attempts: (string | null)[] = [];
  const add = podman.add.bind(podman);
  podman.add = (session, fields) => {
    attempts.push(fields?.attempt ?? null);
    return add(session, fields);
  };
  expect(await start()).toBe('c2');
  expect(new Set(attempts).size).toBe(2);
  const again = aStart({ create: ['late', 'late'] });
  const arrivals: (() => void)[] = [];
  const answer = again.podman.pause;
  again.podman.pause = (label, arrives) => {
    if (label === 'create') arrivals.push(arrives);
    return answer(label, arrives);
  };
  await again.start();
  for (const arrives of arrivals.slice(0, 2)) arrives();
  expect(new Set([...again.podman.all.values()].map(({ attempt }) => attempt)).size).toBe(1);
  expect(again.podman.all.size).toBe(3);
});

it('an agent that may not start leaves no container', async () => {
  const { podman, start } = aStart();
  await expect(start(() => false)).rejects.toThrow(StartRefusedError);
  await expect(
    start(
      () => true,
      () => Promise.reject(new Error('not noted')),
    ),
  ).rejects.toThrow('not noted');
  expect(podman.calls).toEqual(['create', 'discard c1', 'create', 'discard c2']);
  expect(podman.all.size).toBe(0);
});

it('nothing comes between the last look and the sending of the start', async () => {
  const { podman, start } = aStart();
  const calls: string[][] = [];
  await start(() => {
    queueMicrotask(() => calls.push([...podman.calls]));
    return true;
  });
  expect(calls).toEqual([['create', 'start c1']]);
});

it('a start that Podman refuses fails with its reason, also if the container cannot be removed', async () => {
  const { podman, start, log } = aStart({ 'start c1': ['refused'], 'discard c1': ['refused'] });
  await expect(start()).rejects.toThrow(new ExecutorFailedError('start c1 failed'));
  expect(podman.calls).toEqual(['create', 'start c1', 'discard c1']);
  expect(log.error).toHaveBeenCalledOnce();
});

it('a create that Podman refuses is not repeated', async () => {
  const { podman, start } = aStart({ create: ['refused'] });
  await expect(start()).rejects.toThrow('create failed');
  expect(podman.calls).toEqual(['create']);
});

it('a node that stays away ends the start after a minute', async () => {
  const { podman, start, pause } = aStart();
  podman.isAvailable = false;
  await expect(start()).rejects.toThrow(NodeUnavailableError);
  expect(podman.calls).toEqual(['create', ...Array<string>(12).fill('list')]);
  expect(pause.mock.calls).toEqual(Array(11).fill([5000]));
});

it('a start that never works gives up after three containers and leaves none', async () => {
  const { podman, start } = aStart({ 'start c1': ['gone'], 'start c2': ['gone'], 'start c3': ['gone'] });
  await expect(start()).rejects.toThrow(NodeUnavailableError);
  expect(podman.all.size).toBe(0);
  const creates = aStart({ create: ['late', 'late', 'late'] });
  await expect(creates.start()).rejects.toThrow(NodeTimeoutError);
  expect(creates.podman.calls).toEqual(['create', 'list', 'create', 'list', 'create', 'list']);
  expect(await aStart({ create: ['late', 'late', 'lost'] }).start()).toBe('c1');
});

const UNCLEAR: [string, Record<string, Outcome[]>, string[]][] = [
  ['the look is refused once', { 'start c1': ['lost'], list: ['refused'] }, ['create', 'start c1', 'list', 'list']],
  ['the removal is refused once', { 'start c1': ['gone'], 'discard c1': ['refused'] }, ['discard c1', 'discard c1', 'create', 'start c2']],
];

it.each(UNCLEAR)('a start without an answer is cleared up, also if %s', async (_, answers, calls) => {
  const { podman, start } = aStart(answers);
  await start();
  expect(podman.calls.slice(-calls.length)).toEqual(calls);
  expect(podman.running(ID)).toHaveLength(1);
});

it.each(['refused', 'gone'] as const)('an agent that nobody can look at is removed before the start fails: %s', async (outcome) => {
  const { podman, start } = aStart({ 'start c1': ['lost'], list: Array<Outcome>(12).fill(outcome) });
  await expect(start()).rejects.toThrow();
  expect(podman.calls.at(-1)).toBe('discard c1');
  expect(podman.running(ID)).toEqual([]);
});

it('a start that is no longer wanted stops asking', async () => {
  const { podman, start, pause } = aStart({ 'start c1': ['lost'], list: Array<Outcome>(12).fill('gone') });
  const isWanted = (): boolean => podman.calls.filter((call) => call === 'list').length < 3;
  await expect(start(undefined, undefined, isWanted)).rejects.toThrow(NodeUnavailableError);
  expect(podman.calls).toEqual(['create', 'start c1', 'list', 'list', 'list', 'discard c1']);
  expect(pause).toHaveBeenCalledTimes(2);
});

const CANCELLED: [string, Outcome, string[]][] = [
  ['create', 'gone', ['create', 'list']],
  ['start c1', 'gone', ['create', 'start c1', 'list', 'discard c1']],
];

it.each(CANCELLED)('no other container is created after a cancel: during %s, %s', async (label, outcome, calls) => {
  const { podman, start, pause } = aStart({ [label]: [outcome] });
  await expect(start(undefined, undefined, () => !podman.calls.includes(label))).rejects.toThrow();
  expect(podman.calls).toEqual(calls);
  expect(pause).not.toHaveBeenCalled();
  expect(podman.all.size).toBe(0);
});

it('a start that Podman calls failed although it happened leaves no agent', async () => {
  const { podman, start } = aStart({ 'start c1': ['done but refused'] });
  await expect(start()).rejects.toThrow('start c1 failed');
  expect(podman.starts.get('c1')).toBe(1);
  expect(podman.calls).toEqual(['create', 'start c1', 'discard c1']);
  expect(podman.all.size).toBe(0);
});

it('a cancel during the pause between two creates is seen', async () => {
  const { podman, start, pause } = aStart({ create: ['gone'] });
  await expect(start(undefined, undefined, () => pause.mock.calls.length === 0)).rejects.toThrow(StartRefusedError);
  expect(podman.calls).toEqual(['create', 'list']);
});

it('slow answers do not make the asking longer than a minute', async () => {
  const { podman, start, waiting } = aStart();
  podman.pause = (label) => {
    if (label === 'create') return Promise.resolve('works');
    waiting.pass(30_000);
    return Promise.resolve('gone');
  };
  await expect(start()).rejects.toThrow(NodeUnavailableError);
  expect(podman.calls).toEqual(['create', 'start c1', 'list', 'list', 'discard c1']);
});

it('each question has a minute of its own, also after a slow create', async () => {
  const { podman, start, waiting } = aStart();
  const answers: Record<string, Outcome[]> = { create: ['lost'], list: ['gone'] };
  podman.pause = (label) => {
    if (label === 'create') waiting.pass(300_000);
    return Promise.resolve(answers[label]?.shift() ?? 'works');
  };
  expect(await start()).toBe('c1');
  expect(podman.calls).toEqual(['create', 'list', 'list', 'start c1']);
});
