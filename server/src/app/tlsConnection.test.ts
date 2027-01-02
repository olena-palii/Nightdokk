import { createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { createServer as createTlsServer } from 'node:tls';
import { afterEach, beforeAll, expect, it } from 'vitest';
import { run } from '../test/realExecutor.ts';
import { TlsConnection } from './tlsConnection.ts';

const open: (() => Promise<void>)[] = [];
let certificate = '';

beforeAll(() => {
  const name = ['-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost'];
  const made = ['-newkey', 'rsa:2048', '-nodes', '-days', '2', '-keyout', '-', '-out', '-'];
  certificate = run(tmpdir(), 'openssl', 'req', '-x509', ...made, ...name);
});

afterEach(async () => {
  for (const close of open.splice(0)) await close();
});

async function portOf(server: Server): Promise<number> {
  const sockets = new Set<Socket>();
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('error', () => undefined);
  });
  open.push(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => server.close(resolve));
  });
  await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('The server has no port');
  return address.port;
}

const withTls = (): Promise<number> =>
  portOf(createTlsServer({ cert: certificate, key: certificate }).on('tlsClientError', () => undefined));

it('a host with a trusted certificate is reached', async () => {
  expect(await new TlsConnection({ port: await withTls(), ca: certificate }).reaches('localhost')).toBe(true);
});

it('a host whose certificate nobody trusts is not reached', async () => {
  expect(await new TlsConnection({ port: await withTls() }).reaches('localhost')).toBe(false);
});

it('a trusted certificate of another host does not count', async () => {
  const lookup = ((_name: string, options: { all?: boolean }, answer: (...given: unknown[]) => void) => {
    if (options.all === true)
      answer(null, [
        { address: '::1', family: 6 },
        { address: '127.0.0.1', family: 4 },
      ]);
    else answer(null, '127.0.0.1', 4);
  }) as never;
  const port = await withTls();
  expect(await new TlsConnection({ port, ca: certificate, lookup }).reaches('other.test')).toBe(false);
});

it('a host that refuses is not reached', async () => {
  const port = await portOf(createServer());
  await open.pop()?.();
  expect(await new TlsConnection({ port }).reaches('localhost')).toBe(false);
});

it('a name that nobody knows is not reached', async () => {
  const lookup = ((_name: string, _options: unknown, answer: (error: Error) => void) => answer(new Error('ENOTFOUND'))) as never;
  expect(await new TlsConnection({ lookup }).reaches('nobody.invalid')).toBe(false);
});

it('a host that does not answer in time is not reached', async () => {
  const port = await portOf(createServer());
  const before = performance.now();
  expect(await new TlsConnection({ port, timeout: 100 }).reaches('localhost')).toBe(false);
  expect(performance.now() - before).toBeLessThan(3000);
});

it.each(['HTTP/1.1 200 OK\r\n\r\n', ''])('a host without TLS is not reached: %j', async (answer) => {
  const port = await portOf(createServer((socket) => void socket.end(answer)));
  expect(await new TlsConnection({ port, ca: certificate }).reaches('localhost')).toBe(false);
});
