import type { OpenAPIHono } from '@hono/zod-openapi';
import { expect, it, onTestFinished } from 'vitest';
import { type Ask, askAt, newLog, openGate } from '../test/devices.ts';
import { createApi, newRoutes } from './app.ts';
import { listen } from './listen.ts';
import { currentDevice, isOnThisComputer, MAY_ASK, type VisitorOf } from './visitors.ts';

const ENDPOINTS = Object.keys(MAY_ASK);
const ONLY_THIS_COMPUTER = ['PUT /api/remote-access', 'POST /api/remote-access/links'];
const ONLY_A_DEVICE = ['DELETE /api/remote-access/devices/current'];
const ONLY_KNOWN = ['DELETE /api/remote-access/devices', 'POST /api/updates/check', 'POST /api/updates/installation'];
const DETAIL_OF_COMPUTER = { detail: 'Do this on the computer that runs Nightdokk' };
const DETAIL_OF_DEVICE = { detail: 'Do this on a connected device' };

const routeOf = (endpoint: string): [string, string] => {
  const [method = '', path = ''] = endpoint.split(' ');
  return [method, path];
};

const apiWith = (...parts: OpenAPIHono[]): OpenAPIHono => createApi({ startId: 'start', log: newLog(), routes: parts });

function everyEndpoint(): OpenAPIHono {
  const routes = newRoutes();
  for (const endpoint of ENDPOINTS) {
    const [method, path] = routeOf(endpoint);
    routes.on(method, path.replaceAll(/\{(\w+)\}/g, ':$1'), (c) => c.text(endpoint));
  }
  return apiWith(routes);
}

type Answers = Readonly<Record<string, string>>;

async function answersTo(ask: (path: string, ask: Ask) => Promise<{ status: number | undefined; text: string }>): Promise<Answers> {
  const found: [string, string][] = [];
  for (const endpoint of ENDPOINTS) {
    const [method, path] = routeOf(endpoint);
    const { status, text } = await ask(path.replaceAll(/\{\w+\}/g, 'x'), { method });
    found.push([endpoint, status === 200 ? text : `${String(status)} ${text}`]);
  }
  return Object.fromEntries(found);
}

const allBut = (refused: readonly (readonly [readonly string[], object])[]): Answers => ({
  ...Object.fromEntries(ENDPOINTS.map((endpoint) => [endpoint, endpoint])),
  ...Object.fromEntries(refused.flatMap(([endpoints, detail]) => endpoints.map((endpoint) => [endpoint, `403 ${JSON.stringify(detail)}`]))),
});

it('a stranger of the home network reaches no endpoint', async () => {
  const { ask, origin } = await openGate(everyEndpoint());

  const answers = await answersTo((path, asked) => ask(path, { ...asked, headers: { Origin: origin } }));

  expect(ENDPOINTS.length).toBeGreaterThan(50);
  expect(Object.values(answers).every((answer) => answer.startsWith('403 Nothing to see here'))).toBe(true);
});

it('a connected device reaches every endpoint but those that let others in', async () => {
  const { ask, connect, origin } = await openGate(everyEndpoint());
  const headers = { Cookie: await connect(), Origin: origin };

  expect(await answersTo((path, asked) => ask(path, { ...asked, headers }))).toEqual(allBut([[ONLY_THIS_COMPUTER, DETAIL_OF_COMPUTER]]));
});

async function onThisComputer(): Promise<(path: string, ask?: Ask) => ReturnType<typeof askAt>> {
  const server = await listen(everyEndpoint(), 0);
  onTestFinished(() => server.close(0));
  return (path, ask) => askAt(server.port, path, ask);
}

it('this computer reaches every endpoint but the one for devices', async () => {
  const ask = await onThisComputer();

  expect(await answersTo(ask)).toEqual(allBut([[ONLY_A_DEVICE, DETAIL_OF_DEVICE]]));
});

it('a page of another site reaches only what has no rule', async () => {
  const ask = await onThisComputer();

  const answers = await answersTo((path, asked) => ask(path, { ...asked, headers: { Origin: 'http://evil.test' } }));

  expect(answers).toEqual(
    allBut([
      [[...ONLY_THIS_COMPUTER, ...ONLY_KNOWN], DETAIL_OF_COMPUTER],
      [ONLY_A_DEVICE, DETAIL_OF_DEVICE],
    ]),
  );
});

it('a flood of headers does not hide the address behind the proxy', async () => {
  const ask = await onThisComputer();
  const flood = Object.fromEntries(Array.from({ length: 1100 }, (_, index) => [`h${String(index)}`, '']));
  const put = (address: string) => ask('/api/remote-access', { method: 'PUT', headers: { ...flood, 'X-Forwarded-For': address } });

  expect((await put('127.0.0.1')).status).toBe(200);
  expect((await put('192.168.1.9')).status).toBe(403);
});

it('an endpoint without a decision does not start', () => {
  const added = newRoutes();
  added.get('/api/secrets/:name', (c) => c.text('secret'));

  expect(() => apiWith(added)).toThrow('Decide in server/src/api/visitors.ts who may ask for GET /api/secrets/:name');
  const otherMethod = newRoutes();
  otherMethod.delete('/api/health', (c) => c.text('gone'));
  expect(() => apiWith(otherMethod)).toThrow('DELETE /api/health');
  const everyMethod = newRoutes();
  everyMethod.all('/api/health', (c) => c.text('anything'));
  expect(() => apiWith(everyMethod)).toThrow('ALL /api/health');
});

const LOCAL = 'localhost:5173';

async function seenAs({ incoming, device }: VisitorOf): Promise<unknown> {
  const routes = newRoutes();
  routes.get('/api/health', (c) => c.json([isOnThisComputer(c), currentDevice(c)]));
  const response = await apiWith(routes).request('/api/health', {}, { incoming, device });
  return response.json();
}

const from = (remoteAddress: string | undefined, headersDistinct: NodeJS.Dict<string[]>): VisitorOf => ({
  incoming: { socket: { remoteAddress }, headersDistinct },
});

it.each(['127.0.0.1', '127.8.9.1', '::1', '::ffff:127.0.0.1'])('the address %s is this computer', async (address) => {
  for (const host of [LOCAL, 'localhost', '127.0.0.1:8000', '[::1]:5173']) {
    expect(await seenAs(from(address, { host: [host] }))).toEqual([true, null]);
    expect(await seenAs(from(address, { host: [host], origin: [`http://${host}`] }))).toEqual([true, null]);
    expect(await seenAs(from('127.0.0.1', { host: [host], 'x-forwarded-for': [address] }))).toEqual([true, null]);
  }
});

const proxied = (...forwarded: string[]): VisitorOf => from('127.0.0.1', { host: [LOCAL], 'x-forwarded-for': forwarded });
const named = (host: string[], origin?: string[]): VisitorOf => from('127.0.0.1', { host, ...(origin && { origin }) });

it.each<[string, VisitorOf]>([
  ['another address', from('192.168.1.9', { host: [LOCAL] })],
  ['another address in the form of IPv6', from('::ffff:192.168.1.9', { host: [LOCAL] })],
  ['a closed connection', from(undefined, { host: [LOCAL] })],
  ['no connection', {}],
  ['another address behind the proxy', proxied('192.168.1.9')],
  ['another address behind two proxies', proxied('192.168.1.9, 127.0.0.1')],
  ['another address behind two proxies, the last one with IPv6', proxied('192.168.1.9, ::1')],
  ['a visitor that writes an address of this computer itself', proxied('127.0.0.1, 192.168.1.9')],
  ['another address in a second header', proxied('127.0.0.1', '192.168.1.9')],
  ['a proxy that hides the address', proxied('unknown')],
  ['another address that says it is a proxy', from('192.168.1.9', { host: [LOCAL], 'x-forwarded-for': ['127.0.0.1'] })],
  ['the address of the home network', named(['192.168.1.20:5173'])],
  ['another name', named(['evil.test'])],
  ['a name that begins like this computer', named(['localhost.evil.test:5173'])],
  ['a name that ends like this computer', named(['evil.localhost'])],
  ['two names', named([LOCAL, 'evil.test'])],
  ['no name', named([])],
  ['another origin', named([LOCAL], ['http://evil.test'])],
  ['another port', named([LOCAL], ['http://localhost:4000'])],
  ['an origin that is hidden', named([LOCAL], ['null'])],
  ['another scheme', named([LOCAL], [`https://${LOCAL}`])],
  ['two origins', named([LOCAL], [`http://${LOCAL}`, 'http://evil.test'])],
  ['the same origin twice', named([LOCAL], [`http://${LOCAL}`, `http://${LOCAL}`])],
])('%s is not taken for this computer', async (_case, visitor) => {
  expect(await seenAs(visitor)).toEqual([false, null]);
});

it('a connected device is never taken for this computer', async () => {
  expect(await seenAs({ ...from('127.0.0.1', { host: [LOCAL] }), device: 'the iPad' })).toEqual([false, 'the iPad']);
});
