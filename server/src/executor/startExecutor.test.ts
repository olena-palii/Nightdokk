import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { execPath, kill } from 'node:process';
import { expect, it, onTestFinished } from 'vitest';
import { EXECUTOR_PROGRAM } from '../test/executorProgram.ts';
import { temporaryFolder } from '../test/storedSession.ts';
import { startExecutor } from './startExecutor.ts';

const SLOW = 60_000;
const NOT_RESPONDING = { kind: 'node_unavailable', message: 'Podman is not responding' };
const WITHOUT_END = { lines: ['still here'], repeat: 1_000_000_000 };

async function started() {
  const executor = await startExecutor({ ...EXECUTOR_PROGRAM, data: temporaryFolder() });
  onTestFinished(executor.stop);
  return executor;
}

it('carries ten thousand requests and ten thousand lines, in order', { timeout: SLOW }, async () => {
  const { connection } = await started();
  const texts = Array.from({ length: 10_000 }, (_, number) => `message ${String(number)} ї\n`);
  const own = texts.map(async (line) => {
    const received: string[] = [];
    await connection.call('executor.echo', { lines: [line], repeat: 1 }, { onLine: (back) => received.push(back) });
    return received;
  });
  const together: string[] = [];
  const all = connection.call('executor.echo', { lines: texts, repeat: 1 }, { onLine: (line) => together.push(line) });
  await expect(all).resolves.toEqual({ lines: 10_000 });
  expect(together).toEqual(texts);
  expect(await Promise.all(own)).toEqual(texts.map((line) => [line]));
});

it('carries a line that is longer than one message may be', { timeout: SLOW }, async () => {
  const { connection } = await started();
  const unit = 'ї\u0001'.repeat(500_000);
  const received: string[] = [];
  await connection.call('executor.echo', { lines: [unit], repeat: 2 }, { onLine: (line) => received.push(line) });
  expect(received.map((line) => line === unit)).toEqual([true, true]);
});

it('stops a stream that is cancelled', { timeout: SLOW }, async () => {
  const { connection } = await started();
  const stop = new AbortController();
  const call = connection.call('executor.echo', WITHOUT_END, { onLine: () => stop.abort(), signal: stop.signal });
  const { lines } = await call;
  expect(lines).toBeGreaterThan(0);
  expect(lines).toBeLessThan(WITHOUT_END.repeat);
});

it('names a method that the executor does not answer yet', { timeout: SLOW }, async () => {
  const { connection } = await started();
  await expect(connection.call('secrets.check', {})).rejects.toMatchObject({ kind: 'not_supported' });
});

it.each(['SIGTERM', 'SIGINT', 'SIGHUP'])('goes on after %s, until the server lets it go', { timeout: SLOW }, async (signal) => {
  const { connection, pid } = await started();
  if (pid === undefined) throw new Error('The executor has no process');
  kill(pid, signal);
  const echo = connection.call('executor.echo', { lines: ['after'], repeat: 1 });
  await expect(echo).resolves.toEqual({ lines: 1 });
});

it('ends the waiting requests when the executor is killed', { timeout: SLOW }, async () => {
  const { connection, pid } = await started();
  const isRunning = Promise.withResolvers<undefined>();
  const waiting = connection.call('executor.echo', WITHOUT_END, { onLine: () => isRunning.resolve(undefined) });
  const ended = expect(waiting).rejects.toMatchObject(NOT_RESPONDING);
  await isRunning.promise;
  if (pid === undefined) throw new Error('The executor has no process');
  kill(pid, 'SIGKILL');
  await ended;
  await expect(connection.call('node.check', {})).rejects.toMatchObject(NOT_RESPONDING);
});

it('ends the executor and its waiting work when the server is killed', { timeout: SLOW }, async () => {
  const owner = spawn(execPath, [path.join(import.meta.dirname, '../test/executorOwner.ts'), temporaryFolder()]);
  owner.stderr.resume();
  const everyHolderOfStderrEnded = once(owner.stderr, 'close');
  const [line] = (await once(owner.stdout, 'data')) as [Buffer];
  expect(line.toString()).toBe('still here\n');
  owner.kill('SIGKILL');
  await everyHolderOfStderrEnded;
});

it('ends an executor that still waits for the folder of another one', { timeout: SLOW }, async () => {
  const data = temporaryFolder();
  const first = await startExecutor({ ...EXECUTOR_PROGRAM, data });
  onTestFinished(first.stop);
  const stop = new AbortController();
  const second = startExecutor({ ...EXECUTOR_PROGRAM, data }, stop.signal);
  const ended = expect(second).rejects.toMatchObject(NOT_RESPONDING);
  stop.abort();
  await ended;
  await expect(startExecutor({ ...EXECUTOR_PROGRAM, data }, stop.signal)).rejects.toThrow('aborted');
  await expect(first.connection.call('executor.echo', { lines: ['a'], repeat: 1 })).resolves.toEqual({ lines: 1 });
});

it('reports a program that is no executor only when it has ended', { timeout: SLOW }, async () => {
  const data = temporaryFolder();
  const python = path.join(data, 'python');
  writeFileSync(python, `#!/bin/sh\necho nonsense\nsleep 1\necho done > '${data}/ended'\n`, { mode: 0o755 });
  await expect(startExecutor({ ...EXECUTOR_PROGRAM, data, python })).rejects.toMatchObject(NOT_RESPONDING);
  expect(readFileSync(path.join(data, 'ended'), 'utf8')).toBe('done\n');
});

it.each([
  ['its program is missing', path.join(import.meta.dirname, 'no-python')],
  ['Node refuses its name', 'python\0'],
])('reports an executor that cannot start, because %s', async (_, python) => {
  await expect(startExecutor({ ...EXECUTOR_PROGRAM, data: temporaryFolder(), python })).rejects.toMatchObject(NOT_RESPONDING);
});
