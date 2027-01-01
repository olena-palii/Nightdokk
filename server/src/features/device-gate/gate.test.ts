import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { connect as connectTo } from 'node:net';
import { text } from 'node:stream/consumers';
import { setImmediate as nextRound } from 'node:timers/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { eventOf, pretendApi } from '../../test/api.ts';
import { type Answer, DAY_MS, MINUTE_MS, newLog, openGate } from '../../test/devices.ts';
import { ID } from '../../test/samples.ts';
import { emptyDatabase } from '../../test/storedSession.ts';
import type { DeviceStore } from '../connected-devices/registry.ts';
import { SqliteRemoteAccessStore } from '../connected-devices/store.ts';
import { sql } from '../../database/sql.ts';
import type { GateParts } from './gate.ts';

const PAGE = 'the site';
const aSite = () => ({ fetch: vi.fn<GateParts['site']['fetch']>(() => new Response(PAGE)) });
const STREAM = `/api/sessions/${ID}/events/stream`;
const HOUR_MS = 60 * MINUTE_MS;
const LAST_BYTES = '--cut--\r\n';
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH', 'TRACE'];

afterEach(() => vi.useRealTimers());

const isRefused = ({ status, headers, text: body }: Answer): boolean =>
  status === 403 && !body.includes(PAGE) && !body.includes('Nightdokk') && headers['set-cookie'] === undefined;

it.each(['/', '/index.html', '/assets/app.js', '/api/health', '/docs', '/connect', '//connect/', 'http://localhost/api/health'])(
  'nothing is served without access: %s',
  async (path) => {
    const site = aSite();
    const { ask, gate, origin } = await openGate(site);
    gate.newLink();

    const answers = await Promise.all(METHODS.map((method) => ask(path, { method, headers: { Origin: origin } })));

    expect(answers.map(isRefused)).toEqual(METHODS.map(() => true));
    expect(site.fetch).not.toHaveBeenCalled();
  },
);

it('a link connects one device and only when it is confirmed', async () => {
  const { ask, gate, origin } = await openGate(aSite());
  const link = gate.newLink();
  for (const method of ['GET', 'HEAD', 'GET']) {
    const preview = await ask(link, { method });
    expect([preview.status, preview.headers['set-cookie']]).toEqual([200, undefined]);
  }
  expect(isRefused(await ask('/'))).toBe(true);

  const connected = await ask(link, { method: 'POST', headers: { Origin: origin } });

  expect([connected.status, connected.headers.location]).toEqual([303, '/']);
  const [setCookie = ''] = connected.headers['set-cookie'] ?? [];
  expect(setCookie.split('; ').slice(1).sort()).toEqual(['HttpOnly', 'Max-Age=2592000', 'Path=/', 'SameSite=Lax']);
  const [cookie = ''] = setCookie.split(';');
  expect((await ask('/', { headers: { Cookie: cookie } })).text).toBe(PAGE);
  expect(isRefused(await ask(link, { method: 'POST', headers: { Origin: origin } }))).toBe(true);
  expect(isRefused(await ask(link))).toBe(true);
});

it('the browser may run only the script of the connect page', async () => {
  const { ask, gate } = await openGate(aSite());

  const page = await ask(gate.newLink());

  const scripts = [...page.text.matchAll(/<script>(.*?)<\/script>/gs)].map(([, script]) => script ?? '');
  expect(scripts).toHaveLength(1);
  const allowed = createHash('sha256').update(scripts.join('')).digest('base64');
  const policy = String(page.headers['content-security-policy']).split('; ');
  expect(policy).toContain("default-src 'none'");
  expect(policy.filter((part) => part.startsWith('script-src'))).toEqual([`script-src 'sha256-${allowed}'`]);
  expect(page.headers['cache-control']).toBe('no-store');
});

it('a browser gets a page that says a used link needs a new one', async () => {
  const { ask } = await openGate(aSite());

  const refused = await ask('/connect/used', { headers: { Accept: 'text/html,*/*' } });

  expect(isRefused(refused)).toBe(true);
  expect(refused.headers['content-type']).toMatch(/^text\/html/);
  expect(refused.text).toContain('Ask for a new one');
});

it('a connected device does not use up another link', async () => {
  const { ask, connect, gate, origin } = await openGate(aSite());
  const Cookie = await connect();
  const link = gate.newLink();

  expect((await ask(link, { method: 'POST', headers: { Origin: origin, Cookie } })).status).toBe(303);
  expect((await ask(link, { headers: { Cookie } })).headers.location).toBe('/');

  expect((await ask(link)).status).toBe(200);
});

it('a device is forgotten after its lifetime and after a restart', async () => {
  const { ask, clock, connect } = await openGate(aSite());
  const headers = { Cookie: await connect() };
  clock.passedMs = 29 * DAY_MS;
  expect((await ask('/', { headers })).text).toBe(PAGE);
  const restarted = await openGate(aSite());
  expect(isRefused(await restarted.ask('/', { headers }))).toBe(true);

  clock.passedMs = 30 * DAY_MS;

  expect(isRefused(await ask('/', { headers }))).toBe(true);
});

it.each([null, 'null', 'http://evil.test', 'https://127.0.0.1:PORT', 'http://127.0.0.1:5173', 'http://localhost:PORT'])(
  'another origin cannot act with the cookie: %s',
  async (template) => {
    const { ask, connect, gate, port } = await openGate(aSite());
    const headers: Record<string, string> = template === null ? {} : { Origin: template.replace('PORT', String(port)) };
    const link = gate.newLink();
    expect(isRefused(await ask(link, { method: 'POST', headers }))).toBe(true);
    const Cookie = await connect(link);

    expect(isRefused(await ask('/api/runs', { method: 'POST', headers: { ...headers, Cookie } }))).toBe(true);
    expect(isRefused(await ask('/', { headers: { ...headers, Cookie } }))).toBe(template !== null);
  },
);

it.each(['evil.test', 'evil.test:PORT', '127.0.0.1', 'localhost:PORT', '0.0.0.0:PORT'])(
  'another host name is refused: %s',
  async (template) => {
    const { ask, connect, gate, port } = await openGate(aSite());
    const Cookie = await connect();
    const Host = template.replace('PORT', String(port));
    const named = { 'X-Forwarded-Host': `127.0.0.1:${String(port)}`, 'X-Forwarded-For': '127.0.0.1' };

    expect(isRefused(await ask('/', { headers: { Host, Cookie, ...named } }))).toBe(true);
    expect(isRefused(await ask(gate.newLink(), { headers: { Host, ...named } }))).toBe(true);
    expect((await ask('/', { headers: { Cookie, ...named } })).text).toBe(PAGE);
  },
);

it.each(['127.0.0.1.', '127.1', '[::ffff:127.0.0.1]', '2130706433'])('another way to write the address gets nothing: %s', async (name) => {
  const site = aSite();
  const { ask, connect, port } = await openGate(site);
  const headers = { Host: `${name}:${String(port)}`, Cookie: await connect() };

  const { status, text: body } = await ask('/', { headers });

  expect([400, 403]).toContain(status);
  expect(body).not.toContain(PAGE);
  expect(site.fetch).not.toHaveBeenCalled();
});

it('a request with two host names or two origins is refused', async () => {
  const { connect, port, origin } = await openGate(aSite());
  const Cookie = await connect();
  const send = async (lines: string[]): Promise<string> => {
    const socket = connectTo(port, '127.0.0.1');
    socket.end([...lines, `Cookie: ${Cookie}`, 'Connection: close', '', ''].join('\r\n'));
    return (await text(socket)).split('\r\n')[0] ?? '';
  };
  const host = `Host: 127.0.0.1:${String(port)}`;

  expect(await send(['GET / HTTP/1.1', host])).toContain('200');
  expect(await send(['GET / HTTP/1.1', host, 'Host: evil.test'])).toMatch(/ 40[03] /);
  expect(await send(['GET / HTTP/1.1', host, `Origin: ${origin}`, 'Origin: http://evil.test'])).toContain('403');
  expect(await send(['GET / HTTP/1.1'])).toMatch(/ 40[03] /);
});

it('every answer tells the browser to share nothing and keeps what the site says itself', async () => {
  const fetch = vi.fn<GateParts['site']['fetch']>(() => new Response(PAGE, { headers: { 'Cache-Control': 'max-age=5' } }));
  const { ask, connect } = await openGate({ fetch });
  const headers = { Cookie: await connect() };
  const shared = {
    'cross-origin-resource-policy': 'same-origin',
    'referrer-policy': 'same-origin',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'SAMEORIGIN',
  };

  expect((await ask('/', { headers })).headers).toMatchObject({ ...shared, 'cache-control': 'max-age=5' });
  fetch.mockImplementation(() => new Response(PAGE));
  expect((await ask('/', { headers })).headers).toMatchObject({ ...shared, 'cache-control': 'no-cache' });
  expect((await ask('/')).headers).toMatchObject({ ...shared, 'cache-control': 'no-store' });
});

const removals = {
  'it is removed': ({ registry }: Opened) => registry.remove(registry.devices()[0]?.id ?? ''),
  'all are removed': ({ registry }: Opened) => registry.removeAll(),
  'the access ends': ({ registry }: Opened) => registry.forgetInMemory(),
};
type Opened = Awaited<ReturnType<typeof openGate>>;

it.each(Object.entries(removals))('an open live stream is cut when %s', async (_when, remove) => {
  const { app, world } = pretendApi();
  const opened = await openGate(app);
  const headers = { Cookie: await opened.connect() };
  const stream = await opened.open(STREAM, { headers });
  world.events.push(eventOf(1));
  await once(stream, 'data');
  const cut = once(stream.resume(), 'error');

  remove(opened);

  expect(await cut).toMatchObject([{ code: 'ECONNRESET' }]);
  const { looks } = world;
  world.events.push(eventOf(2));
  expect(isRefused(await opened.ask(STREAM, { headers }))).toBe(true);
  expect(world.looks).toBe(looks);
});

it('the other devices keep their live stream when one is removed', async () => {
  const { app, world } = pretendApi();
  const opened = await openGate(app);
  const first = await opened.open(STREAM, { headers: { Cookie: await opened.connect() } });
  const second = await opened.open(STREAM, { headers: { Cookie: await opened.connect() } });
  const cut = once(first.resume(), 'error');

  removals['it is removed'](opened);
  await cut;
  world.events.push(eventOf(7));

  const [chunk] = (await once(second, 'data')) as [Buffer];
  expect(chunk.toString()).toContain('id: 7');
});

it('an open request is cut when the thirty days are over, and not before', async () => {
  const body = () => new ReadableStream({ start: (controller) => controller.enqueue(new TextEncoder().encode('first')) });
  const { clock, connect, open } = await openGate({ fetch: () => new Response(body()) });
  const headers = { Cookie: await connect() };
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
  const stream = await open('/', { headers });
  await once(stream, 'data');
  const cut = once(stream.resume(), 'error');
  clock.passedMs = 30 * DAY_MS - 1;
  await vi.advanceTimersByTimeAsync(HOUR_MS);
  expect(vi.getTimerCount()).toBe(1);

  clock.passedMs += 2;
  await vi.advanceTimersByTimeAsync(2);

  expect(await cut).toMatchObject([{ code: 'ECONNRESET' }]);
});

async function startUploads() {
  const { app, actions } = pretendApi();
  const answers: Promise<Response>[] = [];
  const secondArrived = Promise.withResolvers<undefined>();
  const site: GateParts['site'] = {
    fetch: (request, env) => {
      const answer = Promise.resolve(app.fetch(request, env));
      if (answers.push(answer) === 2) secondArrived.resolve(undefined);
      return answer;
    },
  };
  const { connect, origin, registry, startAsking } = await openGate(site);
  const part = (name: string, content: string) => `--cut\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${content}\r\n`;
  const headers = { Cookie: await connect(), Origin: origin, 'Content-Type': 'multipart/form-data; boundary=cut' };
  const upload = (): ReturnType<typeof startAsking> => {
    const asked = startAsking(`/api/sessions/${ID}/reply`, { method: 'POST', headers });
    asked.write(part('question', '1') + part('text', 'hello'));
    return asked;
  };
  const whole = upload();
  whole.end(LAST_BYTES);
  await once(whole, 'response');
  expect(actions.reply).toHaveBeenCalledOnce();
  const asked = upload();
  const cut = once(asked, 'error');
  await secondArrived.promise;
  return { actions, asked, cut, registry, answer: () => answers[1] };
}

it('an upload that is still on its way does nothing when its device is removed', async () => {
  const { actions, answer, cut, registry } = await startUploads();

  registry.removeAll();

  expect(await cut).toMatchObject([{ code: 'ECONNRESET' }]);
  expect((await answer())?.status).toBe(400);
  expect(actions.reply).toHaveBeenCalledOnce();
});

it('the last bytes of an upload that arrive right after the removal do nothing', async () => {
  const { actions, answer, asked, cut, registry } = await startUploads();
  await nextRound();

  asked.end(LAST_BYTES);
  registry.removeAll();

  await cut;
  expect((await answer())?.status).toBe(400);
  expect(actions.reply).toHaveBeenCalledOnce();
});

it('a device that removes itself still gets its answer, and then nothing more', async () => {
  const site = aSite();
  const { ask, connect, origin, registry } = await openGate(site);
  const headers = { Cookie: await connect(), Origin: origin };
  site.fetch.mockImplementation((_request, { device }) => {
    registry.remove(device ?? '');
    return new Response('removed');
  });

  expect((await ask('/', { method: 'DELETE', headers })).text).toBe('removed');
  expect(isRefused(await ask('/', { headers }))).toBe(true);
});

it('a device that has its answer is no longer watched', async () => {
  const ended = Promise.withResolvers<undefined>();
  const site = aSite();
  site.fetch.mockImplementation((_request, { outgoing }) => {
    expect(vi.getTimerCount()).toBe(1);
    outgoing.once('close', () => ended.resolve(undefined));
    return new Response(PAGE);
  });
  const { ask, connect } = await openGate(site);
  const headers = { Cookie: await connect() };
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

  expect((await ask('/', { headers })).text).toBe(PAGE);

  await ended.promise;
  expect(vi.getTimerCount()).toBe(0);
});

it('a device that cannot be saved gets no cookie and can try again', async () => {
  const database = emptyDatabase();
  const store: DeviceStore = new SqliteRemoteAccessStore(database, newLog());
  const { ask, gate, log, origin, registry } = await openGate(aSite(), { store });
  const link = gate.newLink();
  const ask1 = () => ask(link, { method: 'POST', headers: { Origin: origin } });

  const failed = await ask1();

  expect([failed.status, failed.headers['set-cookie']]).toEqual([500, undefined]);
  expect(registry.devices()).toEqual([]);
  expect(log.error).toHaveBeenCalledOnce();
  expect(JSON.stringify(log.error.mock.calls) + String(log.error.mock.calls[0]?.[1])).not.toContain(link.split('/').at(-1));
  database.run(sql`INSERT INTO remote_access (id, address, port) VALUES (1, '127.0.0.1', 1)`);
  expect((await ask1()).status).toBe(303);
  expect(store.devices().size).toBe(1);
});
