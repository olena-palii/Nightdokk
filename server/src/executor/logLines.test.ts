import { existsSync } from 'node:fs';
import path from 'node:path';
import { kill } from 'node:process';
import { setImmediate } from 'node:timers/promises';
import { expect, it } from 'vitest';
import { ExecutorFailedError, NodeUnavailableError } from '../core/errors.ts';
import { NoSuchContainerError } from '../core/executor.ts';
import { pretendPodman } from '../test/pretendPodman.ts';
import { startedNode } from '../test/realExecutor.ts';
import { idOf } from '../test/samples.ts';
import { temporaryFolder } from '../test/storedSession.ts';
import { NodeExecutors } from './nodeExecutors.ts';

const SLOW = 60_000;
const FOLLOWED = { container: 'c1', after: 0, follow: true, max_bytes: null };
const WITHOUT_END = working('echo one; echo two; exec sleep 600');

function working(live: string, end = 'exec sleep 600'): string {
  return `case "$1 $2" in 'ps --no-trunc') echo c1 ;; 'container inspect') ;; 'wait --') ${end} ;; *) ${live} ;; esac`;
}

function endlessPodman() {
  const podman = pretendPodman('');
  podman.write(`[ "$1" = logs ] && ${podman.held}\n${WITHOUT_END}`);
  return { ...podman, hasEnded: podman.ended() };
}

async function collected(lines: AsyncIterable<string>, into: string[] = []): Promise<string[]> {
  for await (const line of lines) into.push(line);
  return into;
}

it('follows the log of a container after a number of lines, until it ends', { timeout: SLOW }, async () => {
  pretendPodman(`echo "$@"; echo warning >&2; echo; printf 'last ї'`);
  const { containers } = await startedNode();
  const whole = ['logs -- c1\n', 'warning\n', '\n', 'last ї'];
  expect(await collected(containers.readLines(FOLLOWED))).toEqual(whole);
  expect(await collected(containers.readLines({ ...FOLLOWED, after: 2 }))).toEqual(whole.slice(2));
  await expect(collected(containers.readLines({ ...FOLLOWED, after: 9 }))).rejects.toThrow('not the same as what was read');
});

it('reads the log of an ended container up to its limit, and leaves lines out after that', { timeout: SLOW }, async () => {
  pretendPodman(`echo "$@"; echo four; echo more`);
  const { containers } = await startedNode();
  const ended = { ...FOLLOWED, follow: false, max_bytes: 17 };
  expect(await collected(containers.readLines(ended))).toEqual(['logs -- c1\n', 'four\n', 'mo']);
  expect(await collected(containers.readLines({ ...ended, after: 1 }))).toEqual(['four\n', 'mo']);
});

it('gives the lines before it reports that Podman failed', { timeout: SLOW }, async () => {
  pretendPodman(working('echo one; echo "no such container" >&2; exit 125'));
  const { containers } = await startedNode();
  const read: string[] = [];
  await expect(collected(containers.readLines(FOLLOWED), read)).rejects.toBeInstanceOf(ExecutorFailedError);
  expect(read).toEqual(['one\n', 'no such container\n']);
  await expect(collected(containers.readLines({ ...FOLLOWED, follow: false, max_bytes: 99 }))).rejects.toThrow('125');
});

it.each([
  ['a container that is gone', 1, NoSuchContainerError],
  ['a Podman that does not respond', 125, NodeUnavailableError],
])('tells %s from another failure', { timeout: SLOW }, async (_, code, error) => {
  pretendPodman('exit 125', code);
  const { containers } = await startedNode();
  await expect(collected(containers.readLines(FOLLOWED))).rejects.toBeInstanceOf(error);
});

it('reads no log before the recovery', { timeout: SLOW }, async () => {
  pretendPodman('echo one');
  const executors = new NodeExecutors(() => false);
  const { containers } = await startedNode(idOf(1), executors);
  await expect(collected(containers.readLines(FOLLOWED))).rejects.toBeInstanceOf(NodeUnavailableError);
  expect(await collected(executors.beforeRecovery(idOf(1)).containers.readLines(FOLLOWED))).toEqual(['one\n']);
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
  const podman = pretendPodman(working('echo one; echo two; i=0; while [ $i -lt 60 ]; do sleep 1; echo; i=$((i + 1)); done'));
  const executors = new NodeExecutors(() => true);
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

it('pauses a container that prints more than the server reads, until it reads on', { timeout: SLOW }, async () => {
  const done = path.join(temporaryFolder(), 'done');
  pretendPodman(
    working(`yes '${'x'.repeat(1000)}' | head -n 40000; echo done > '${done}'`, `while [ ! -e '${done}' ]; do sleep 0.1; done`),
  );
  const { containers, connection } = await startedNode();
  const lines = containers.readLines(FOLLOWED)[Symbol.asyncIterator]();
  await lines.next();
  await connection.call('executor.echo', { lines: ['x'.repeat(1000)], repeat: 100_000 });
  expect(existsSync(done)).toBe(false);
  expect(await collected({ [Symbol.asyncIterator]: () => lines })).toHaveLength(39_999);
  expect(existsSync(done)).toBe(true);
});

it('refuses a log with the wrong kind of limit', { timeout: SLOW }, async () => {
  pretendPodman('echo one');
  const { containers } = await startedNode();
  await expect(collected(containers.readLines({ ...FOLLOWED, follow: false }))).rejects.toThrow('needs one');
  await expect(collected(containers.readLines({ ...FOLLOWED, max_bytes: 5 }))).rejects.toThrow('needs one');
});

it.each(['before', 'after'])(
  'a reader that stops early does not learn that the executor ended just %s that',
  { timeout: SLOW },
  async (when) => {
    pretendPodman(WITHOUT_END);
    const { containers, connection } = await startedNode();
    const lines = containers.readLines(FOLLOWED)[Symbol.asyncIterator]();
    await lines.next();
    const end = async (): Promise<void> => {
      connection.end(new Error('The executor has ended'));
      await setImmediate();
    };
    if (when === 'before') await end();
    const left = lines.return?.();
    if (when === 'after') await end();
    await expect(left).resolves.toMatchObject({ done: true });
  },
);
