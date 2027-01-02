import { kill } from 'node:process';
import { expect, it } from 'vitest';
import { ExecutorFailedError, NodeUnavailableError } from '../core/errors.ts';
import { pretendPodman } from '../test/pretendPodman.ts';
import { startedNode } from '../test/realExecutor.ts';
import { idOf } from '../test/samples.ts';
import { NodeExecutors } from './nodeExecutors.ts';

const SLOW = 60_000;
const FOLLOWED = { container: 'c1', after: 0, follow: true, max_bytes: null };
const WITHOUT_END = 'echo one; echo two; exec sleep 600';

function endlessPodman() {
  const podman = pretendPodman('');
  podman.write(`${podman.held}\n${WITHOUT_END}`);
  return { ...podman, hasEnded: podman.ended() };
}

async function collected(lines: AsyncIterable<string>, into: string[] = []): Promise<string[]> {
  for await (const line of lines) into.push(line);
  return into;
}

it('follows the log of a container after a number of lines, until it ends', { timeout: SLOW }, async () => {
  pretendPodman(`echo "$@"; echo warning >&2; echo; printf 'last ї'`);
  const { containers } = await startedNode();
  const whole = ['logs --follow -- c1\n', 'warning\n', '\n', 'last ї'];
  expect(await collected(containers.readLines(FOLLOWED))).toEqual(whole);
  expect(await collected(containers.readLines({ ...FOLLOWED, after: 2 }))).toEqual(whole.slice(2));
  expect(await collected(containers.readLines({ ...FOLLOWED, after: 9 }))).toEqual([]);
});

it('reads the log of an ended container up to its limit, and leaves lines out after that', { timeout: SLOW }, async () => {
  pretendPodman(`echo "$@"; echo four; echo more`);
  const { containers } = await startedNode();
  const ended = { ...FOLLOWED, follow: false, max_bytes: 17 };
  expect(await collected(containers.readLines(ended))).toEqual(['logs -- c1\n', 'four\n', 'mo']);
  expect(await collected(containers.readLines({ ...ended, after: 1 }))).toEqual(['four\n', 'mo']);
});

it('gives the lines before it reports that Podman failed', { timeout: SLOW }, async () => {
  pretendPodman('echo one; echo "no such container" >&2; exit 125');
  const { containers } = await startedNode();
  const read: string[] = [];
  await expect(collected(containers.readLines(FOLLOWED), read)).rejects.toBeInstanceOf(ExecutorFailedError);
  expect(read).toEqual(['one\n', 'no such container\n']);
  await expect(collected(containers.readLines({ ...FOLLOWED, follow: false, max_bytes: 99 }))).rejects.toThrow('125');
});

it.each(['a cancel', 'a reader that stops early'])('ends Podman after %s', { timeout: SLOW }, async (way) => {
  const podman = endlessPodman();
  const { containers } = await startedNode();
  const stop = new AbortController();
  const lines = containers.readLines(FOLLOWED, stop.signal)[Symbol.asyncIterator]();
  expect(await lines.next()).toEqual({ done: false, value: 'one\n' });
  if (way === 'a cancel') {
    stop.abort(new Error('cancelled'));
    await expect(lines.next()).rejects.toThrow('cancelled');
  } else await lines.return?.();
  expect(await podman.hasEnded).toBe('');
});

it('ends Podman soon after the server lets the executor go', { timeout: SLOW }, async () => {
  const podman = endlessPodman();
  const { containers, stop } = await startedNode();
  const lines = containers.readLines(FOLLOWED)[Symbol.asyncIterator]();
  await lines.next();
  await lines.next();
  const next = expect(lines.next()).rejects.toBeInstanceOf(NodeUnavailableError);
  const begun = performance.now();
  await stop();
  await next;
  expect(performance.now() - begun).toBeLessThan(8000);
  expect(await podman.hasEnded).toBe('');
});

it('goes on after its last line with a new executor', { timeout: SLOW }, async () => {
  const podman = pretendPodman('echo one; echo two; i=0; while [ $i -lt 60 ]; do sleep 1; echo; i=$((i + 1)); done');
  const executors = new NodeExecutors();
  const first = await startedNode(idOf(1), executors);
  const lines = first.containers.readLines(FOLLOWED)[Symbol.asyncIterator]();
  expect([await lines.next(), await lines.next()].map(({ value }) => value as string)).toEqual(['one\n', 'two\n']);
  if (first.pid === undefined) throw new Error('The executor has no process');
  kill(first.pid, 'SIGKILL');
  await first.connection.ended;
  await expect(collected({ [Symbol.asyncIterator]: () => lines })).rejects.toBeInstanceOf(NodeUnavailableError);
  podman.write('echo one; echo two; echo three');
  await startedNode(idOf(1), executors);
  expect(await collected(first.containers.readLines({ ...FOLLOWED, after: 2 }))).toEqual(['three\n']);
});

it('does not take more lines than it can hold from a container that prints without end', { timeout: SLOW }, async () => {
  pretendPodman(`exec yes '${'x'.repeat(1000)}'`);
  const { containers, connection } = await startedNode();
  const before = process.memoryUsage().heapUsed;
  const lines = containers.readLines(FOLLOWED)[Symbol.asyncIterator]();
  await lines.next();
  const echo = { lines: ['x'.repeat(1000)], repeat: 50_000 };
  await connection.call('executor.echo', echo);
  await connection.call('executor.echo', echo);
  expect(process.memoryUsage().heapUsed - before).toBeLessThan(200 * 1024 * 1024);
  for (let count = 0; count < 20_000; count += 1) expect((await lines.next()).value).toHaveLength(1001);
  await lines.return?.();
});

it('refuses a log with the wrong kind of limit', { timeout: SLOW }, async () => {
  pretendPodman('echo one');
  const { containers } = await startedNode();
  await expect(collected(containers.readLines({ ...FOLLOWED, follow: false }))).rejects.toThrow('needs one');
  await expect(collected(containers.readLines({ ...FOLLOWED, max_bytes: 5 }))).rejects.toThrow('needs one');
});
