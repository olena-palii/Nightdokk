import { PassThrough } from 'node:stream';
import { text } from 'node:stream/consumers';
import { setImmediate } from 'node:timers/promises';
import { expect, it } from 'vitest';
import { Connection } from './connection.ts';

const NODE = '3f2b8c1e-6a4d-4e0b-9a57-1c2d3e4f5a6b';
const HELLO = { hello: { protocol: 5, node: NODE } };
const NOT_RESPONDING = { kind: 'node_unavailable', message: 'Podman is not responding' };

function connected(...messages: unknown[]) {
  const input = new PassThrough();
  const output = new PassThrough();
  const connection = new Connection(input, output);
  const answer = (...lines: unknown[]) => lines.forEach((line) => input.write(`${JSON.stringify(line)}\n`));
  answer(...messages);
  return { connection, input, output, answer };
}

const piece = (index: number, words: string, isLast = true) => ({
  id: 0,
  line: { index, text: words, is_last: isLast },
});

it('gives each request its own answer, whatever the order of the answers', async () => {
  const { connection, answer } = connected(HELLO);
  const first = connection.call('node.has_image', { image: 'one' });
  const second = connection.call('node.has_image', { image: 'two' });
  answer({ id: 1, result: { found: true } }, { id: 0, result: { found: null } });
  await expect(first).resolves.toEqual({ found: null });
  await expect(second).resolves.toEqual({ found: true });
});

it('writes ten thousand requests in the order of the calls', async () => {
  const { connection, output, input } = connected(HELLO);
  const calls = Array.from({ length: 10_000 }, (_, number) => connection.call('node.has_image', { image: String(number) }));
  const settled = Promise.allSettled(calls);
  output.end();
  const written = (await text(output)).trim().split('\n');
  input.end();
  await settled;
  const images = written.map((line) => (JSON.parse(line) as { params: { image: string } }).params.image);
  expect(images).toEqual(Array.from({ length: 10_000 }, (_, number) => String(number)));
});

it('keeps the kind and the problem of an error', async () => {
  const { connection, answer } = connected(HELLO);
  const close = connection.call('github.close_pull_request', { repository: { owner: 'o', name: 'n' }, number: 7 });
  answer({ id: 0, error: { kind: 'remote', message: 'Sign in again', problem: 'signed_out' } });
  await expect(close).rejects.toMatchObject({ kind: 'remote', message: 'Sign in again', problem: 'signed_out' });
});

it('joins the pieces of a long line', async () => {
  const { connection, answer } = connected(HELLO);
  const lines: string[] = [];
  const call = connection.call('executor.echo', { lines: [], repeat: 1 }, { onLine: (line) => lines.push(line) });
  answer(piece(0, 'ab', false), piece(0, 'cd'), piece(1, 'e'), { id: 0, result: { lines: 2 } });
  await call;
  expect(lines).toEqual(['abcd', 'e']);
});

it('sends a cancel and still waits for the answer', async () => {
  const { connection, output, answer } = connected(HELLO);
  const stop = new AbortController();
  const call = connection.call('executor.echo', { lines: [], repeat: 1 }, { signal: stop.signal });
  stop.abort();
  answer({ id: 0, result: { lines: 3 } });
  await expect(call).resolves.toEqual({ lines: 3 });
  output.end();
  expect((await text(output)).trim().split('\n').at(-1)).toBe('{"cancel":0}');
});

it('sends nothing for a call that was cancelled before it began', async () => {
  const { connection, output } = connected(HELLO);
  await expect(connection.call('node.check', {}, { signal: AbortSignal.abort() })).rejects.toThrow('aborted');
  output.end();
  expect(await text(output)).toBe('');
});

it('cancels a request whose reader fails, and reports that failure', async () => {
  const { connection, output, answer } = connected(HELLO);
  const onLine = () => {
    throw new Error('The disk is full');
  };
  const call = connection.call('executor.echo', { lines: [], repeat: 1 }, { onLine });
  answer(piece(0, 'a'), piece(1, 'b'), { id: 0, result: { lines: 2 } });
  await expect(call).rejects.toThrow('The disk is full');
  output.end();
  expect((await text(output)).match(/cancel/g)).toHaveLength(1);
});

it('pauses a request while its reader has no room, and goes on when all of it is free', async () => {
  const { connection, output, answer } = connected(HELLO);
  const rooms = [Promise.withResolvers<undefined>(), Promise.withResolvers<undefined>()];
  let taken = 0;
  const onLine = () => rooms[taken++]?.promise;
  const call = connection.call('executor.echo', { lines: [], repeat: 1 }, { onLine });
  answer(piece(0, 'a'), piece(1, 'b'), piece(2, 'c'));
  await setImmediate();
  expect(taken).toBe(3);
  rooms[0]?.resolve(undefined);
  await setImmediate();
  const written = () => String(output.read()).trim().split('\n').slice(-1);
  expect(written()).toEqual(['{"pause":0}']);
  rooms[1]?.resolve(undefined);
  await setImmediate();
  expect(written()).toEqual(['{"resume":0}']);
  answer({ id: 0, result: { lines: 3 } });
  await call;
});

it('cancels a request whose reader fails later, and tells nothing about one that has ended', async () => {
  const { connection, output, answer } = connected(HELLO);
  const onLine = () => Promise.reject(new Error('The disk is full'));
  const failing = connection.call('executor.echo', { lines: [], repeat: 1 }, { onLine });
  answer(piece(0, 'a'));
  await setImmediate();
  answer({ id: 0, result: { lines: 1 } });
  await expect(failing).rejects.toThrow('The disk is full');
  expect(String(output.read())).toContain('{"cancel":0}');

  const room = Promise.withResolvers<undefined>();
  const ended = connection.call('executor.echo', { lines: [], repeat: 1 }, { onLine: () => room.promise });
  answer({ ...piece(0, 'a'), id: 1 }, { id: 1, result: { lines: 1 } });
  await ended;
  room.resolve(undefined);
  await setImmediate();
  expect(String(output.read())).not.toContain('resume');
});

it('refuses a request that is too long and keeps the connection', async () => {
  const { connection, answer } = connected(HELLO);
  const long = connection.call('node.has_image', { image: 'x'.repeat(8 * 1024 * 1024) });
  await expect(long).rejects.toMatchObject({ kind: 'invalid_request' });
  const next = connection.call('node.check', {});
  answer({ id: 1, result: { available: true } });
  await expect(next).resolves.toEqual({ available: true });
});

it.each([
  ['an unknown message', { id: 0, answer: 1 }],
  ['a result of another shape', { id: 0, result: { available: 'yes' } }],
  ['a result with an unknown field', { id: 0, result: { available: true, more: 1 } }],
  ['an answer to nothing', { id: 5, result: { available: true } }],
  ['a line out of order', piece(1, 'b')],
  ['a second greeting', HELLO],
])('ends every waiting request after %s', async (_, message) => {
  const { connection, output, answer } = connected(HELLO);
  const broken = connection.call('node.check', {});
  const other = connection.call('node.has_image', { image: 'a' });
  answer(message);
  await expect(broken).rejects.toMatchObject(NOT_RESPONDING);
  await expect(other).rejects.toMatchObject(NOT_RESPONDING);
  await expect(connection.call('node.check', {})).rejects.toMatchObject(NOT_RESPONDING);
  expect(output.destroyed).toBe(true);
});

it.each([
  ['another version of the messages', { hello: { protocol: 6, node: NODE } }],
  ['an answer before the greeting', { id: 0, result: { available: true } }],
])('does not connect after %s', async (_, message) => {
  const { connection, answer } = connected();
  const call = connection.call('node.check', {});
  answer(message);
  await expect(connection.hello).rejects.toMatchObject(NOT_RESPONDING);
  await expect(call).rejects.toMatchObject(NOT_RESPONDING);
});

it('reads the last answers of an executor that no longer listens', async () => {
  const { connection, output, answer } = connected(HELLO);
  const call = connection.call('node.check', {});
  output.destroy();
  await setImmediate();
  answer({ id: 0, result: { available: false } });
  await expect(call).resolves.toEqual({ available: false });
});
