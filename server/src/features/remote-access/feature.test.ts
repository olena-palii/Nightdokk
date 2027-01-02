import { once } from 'node:events';
import { rmSync } from 'node:fs';
import { type AddressInfo, connect as connectTo, createServer } from 'node:net';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sql } from '../../database/sql.ts';
import { askAt, DAY_MS, MINUTE_MS } from '../../test/devices.ts';
import { API, type Computer, type ConnectedTablet, startComputer, type State, visitorAt, writePages } from '../../test/remoteAccess.ts';
import { temporaryFolder } from '../../test/storedSession.ts';
import { RemoteAccessService } from './service.ts';

const REFUSED_CONNECTION = { code: 'ECONNREFUSED' };
const stateIn = ({ text }: { text: string }): State => JSON.parse(text) as State;
const detailIn = ({ text }: { text: string }): unknown => (JSON.parse(text) as { detail: unknown }).detail;
const statusOf = async (answer: Promise<{ status: number | undefined }>): Promise<number | undefined> => (await answer).status;
const pageOf = async (tablet: ConnectedTablet, where = '/'): Promise<string> => (await tablet.get(where)).text;

afterEach(() => vi.useRealTimers());

async function freePort(): Promise<number> {
  const server = createServer();
  await once(server.listen(0, '127.0.0.1'), 'listening');
  const { port } = server.address() as AddressInfo;
  await once(server.close(), 'close');
  return port;
}

async function connected(): Promise<{ computer: Computer; tablet: ConnectedTablet }> {
  const computer = await startComputer();
  await computer.turnOn();
  return { computer, tablet: await computer.connect() };
}

it('network access is off until it is turned on', async () => {
  const computer = await startComputer();

  expect(await computer.state()).toEqual({
    enabled: false,
    available: false,
    problem: null,
    unused_link: null,
    on_this_computer: true,
    devices: [],
  });
  const refused = await computer.ask('POST', '/links');
  expect([refused.status, detailIn(refused)]).toEqual([409, 'Remote access is off']);
  expect(computer.builds).toEqual([]);
});

it('a link connects one device to the product', async () => {
  const computer = await startComputer();
  await computer.turnOn();
  const visitor = visitorAt((await computer.newLink()).url);
  for (const where of ['/', '/api/health', API, '/docs']) expect((await visitor.get(where)).status).toBe(403);
  expect((await visitor.get(visitor.link)).status).toBe(200);

  const answer = await visitor.ask('POST', visitor.link);

  expect(answer.status).toBe(303);
  const tablet = visitorAt(visitor.url, answer.headers['set-cookie']?.[0]?.split(';')[0]);
  expect(tablet.cookie.split('=')[0]).toBe(`nightdokk-${String(visitor.port)}`);
  expect(await pageOf(tablet)).toBe('the product');
  expect(JSON.parse(await pageOf(tablet, '/api/health'))).toMatchObject({ status: 'ok' });
  expect(await pageOf(tablet, '/prototype.html')).toBe('the prototype');
  for (const where of ['/docs', '/openapi.json', '/other.html', '/api', '/api/other']) expect((await tablet.get(where)).status).toBe(404);
  expect((await tablet.get('/api')).text).toBe('Not Found');
  expect((await visitor.get('/prototype.html')).status).toBe(403);
  expect((await visitor.ask('POST', visitor.link)).status).toBe(403);
  const state = await computer.state();
  expect(state.devices).toMatchObject([{ name: 'iPad, Safari', this_device: false }]);
  expect(JSON.stringify(state)).not.toContain(visitor.link.split('/').at(-1));
});

it('a connected device gets a newer page without a restart', async () => {
  const { computer, tablet } = await connected();
  expect(await pageOf(tablet)).toBe('the product');

  computer.world.newerPages = writePages(path.join(temporaryFolder(), 'newer'), { 'index.html': 'a newer page' });

  expect(await pageOf(tablet)).toBe('a newer page');
  expect(await pageOf(tablet, '/own.js')).toBe('own');
  expect(JSON.parse(await pageOf(tablet, '/api/health'))).toMatchObject({ status: 'ok' });
  expect((await tablet.get('/other.js')).status).toBe(404);
  expect((await visitorAt(tablet.url).get('/')).status).toBe(403);
});

it('a site that is already built is served from its own folder and stays there', async () => {
  const folder = temporaryFolder();
  const builtSite = writePages(path.join(folder, 'site'), { 'index.html': 'installed' });
  writePages(folder, { 'private.txt': 'private' });
  const computer = await startComputer({ builtSite });
  await computer.turnOn();
  const tablet = await computer.connect();

  expect(await pageOf(tablet)).toBe('installed');
  for (const where of ['/../private.txt', '/%2e%2e/private.txt', '/..%2fprivate.txt']) {
    const refused = await tablet.get(where);
    expect([400, 404]).toContain(refused.status);
    expect(refused.text).not.toContain('private');
  }
  expect((await visitorAt(tablet.url).get('/')).status).toBe(403);
  await computer.stop();
  expect(computer.builds).toEqual([]);
  expect(computer.pagesLeft()).toEqual(['index.html']);
});

it('an installed site whose folder is gone is not opened', async () => {
  const builtSite = path.join(temporaryFolder(), 'gone');
  const computer = await startComputer({ builtSite });

  expect((await computer.change(true)).status).toBe(500);

  expect((await computer.state()).enabled).toBe(false);
  writePages(builtSite, { 'index.html': 'installed' });
  await computer.turnOn();
  expect(await pageOf(await computer.connect())).toBe('installed');
});

it('an unused link expires after ten minutes', async () => {
  const computer = await startComputer();
  await computer.turnOn();
  const made = await computer.newLink();
  expect(made).toMatchObject({ expires_at: new Date(Date.parse(computer.clock.now()) + 10 * MINUTE_MS).toISOString() });
  const visitor = visitorAt(made.url);
  computer.clock.passedMs = 10 * MINUTE_MS - 1000;
  expect((await visitor.get(visitor.link)).status).toBe(200);

  computer.clock.passedMs = 10 * MINUTE_MS;

  expect((await visitor.get(visitor.link)).status).toBe(403);
  expect((await visitor.ask('POST', visitor.link)).status).toBe(403);
});

it('a new link turns off the unused one and keeps the devices', async () => {
  const { computer, tablet } = await connected();
  const earlier = visitorAt((await computer.newLink()).url);
  const latest = visitorAt((await computer.newLink()).url);

  expect((await earlier.get(earlier.link)).status).toBe(403);
  expect((await earlier.ask('POST', earlier.link)).status).toBe(403);
  expect((await latest.ask('POST', latest.link)).status).toBe(303);
  expect(await pageOf(tablet)).toBe('the product');
});

it('a device may remove every device but not let others in', async () => {
  const { computer, tablet } = await connected();
  const other = await computer.connect();
  expect((await tablet.ask('POST', `${API}/links`)).status).toBe(403);
  expect((await tablet.ask('PUT', API)).status).toBe(403);
  const seen = stateIn(await tablet.get(API));
  expect(seen.on_this_computer).toBe(false);
  expect(seen.devices.map((device) => device.this_device)).toEqual([true, false]);

  const removed = await tablet.ask('DELETE', `${API}/devices`);

  expect([removed.status, stateIn(removed).devices]).toEqual([200, []]);
  expect((await other.get('/')).status).toBe(403);
  expect((await tablet.get('/')).status).toBe(403);
  expect(await computer.state()).toMatchObject({ enabled: true, devices: [] });
  expect(await pageOf(await computer.connect())).toBe('the product');
});

it('a device disconnects only itself', async () => {
  const { computer, tablet } = await connected();
  const other = await computer.connect();
  const kept = (await computer.state()).devices[1]?.id;
  expect(kept).toBeDefined();

  const gone = await tablet.ask('DELETE', `${API}/devices/current`);

  expect(gone.status).toBe(200);
  expect(stateIn(gone).devices).toMatchObject([{ id: kept, this_device: false }]);
  expect((await tablet.get('/')).status).toBe(403);
  expect(await pageOf(other)).toBe('the product');
  expect((await computer.state()).devices.map(({ id }) => id)).toEqual([kept]);
});

it('the computer itself has no device to disconnect', async () => {
  const { computer } = await connected();

  expect((await computer.ask('DELETE', '/devices/current')).status).toBe(403);
  expect((await computer.state()).devices).toHaveLength(1);
});

it.each<Record<string, string>>([
  { 'X-Forwarded-For': '192.168.1.9' },
  { Host: '192.168.1.20:5173' },
  { Host: 'evil.test' },
  { Host: 'localhost.evil.test:5173' },
  { Origin: 'http://evil.test' },
  { Origin: 'http://localhost:4000' },
  { Origin: 'null' },
])('a forwarded or foreign request is not taken for this computer: %o', async (headers) => {
  const { computer } = await connected();

  expect(await statusOf(computer.ask('POST', '/links', { headers }))).toBe(403);
  expect(await statusOf(computer.ask('PUT', '', { headers, body: { enabled: false } }))).toBe(403);
  expect(await statusOf(computer.ask('DELETE', '/devices', { headers }))).toBe(403);
  const state = stateIn(await computer.ask('GET', '', { headers }));
  expect([state.on_this_computer, state.devices.length]).toEqual([false, 1]);
});

it.each(['127.0.0.1', '::1', '::ffff:127.0.0.1'])('the page on this computer makes links: %s', async (address) => {
  const computer = await startComputer();
  await computer.turnOn();
  const headers = { Host: 'localhost:5173', Origin: 'http://localhost:5173', 'X-Forwarded-For': address };

  expect((await computer.ask('POST', '/links', { headers })).status).toBe(201);
});

describe.each(['removed', 'turned off'])('when access is %s', (ending) => {
  it('losing access cuts an open event stream', async () => {
    const { computer, tablet } = await connected();
    const stream = await tablet.open('/api/stream');
    const [first] = (await once(stream, 'data')) as [Buffer];
    expect(first.toString()).toBe('data: first\n\n');
    const cut = once(stream.resume(), 'error');

    const answer = await (ending === 'removed' ? computer.ask('DELETE', '/devices') : computer.change(false));

    expect(stateIn(answer).devices).toEqual([]);
    expect(await cut).toMatchObject([{ code: 'ECONNRESET' }]);
    if (ending === 'removed') expect((await tablet.get('/api/stream')).status).toBe(403);
    else await expect(tablet.get('/api/stream')).rejects.toMatchObject(REFUSED_CONNECTION);
  });
});

it('turning off closes the port and forgets the devices', async () => {
  const { computer, tablet } = await connected();

  const off = stateIn(await computer.change(false));

  expect([off.enabled, off.devices]).toEqual([false, []]);
  await expect(tablet.get('/')).rejects.toMatchObject(REFUSED_CONNECTION);
  expect(computer.builds).toHaveLength(1);
  expect(computer.buildsLeft()).toEqual([]);
});

it('a connection that asks for nothing does not keep the access open', async () => {
  const { computer, tablet } = await connected();
  const silent = connectTo(tablet.port, '127.0.0.1');
  await once(silent, 'connect');
  const closed = once(silent, 'close');
  silent.on('error', () => undefined);

  await computer.change(false);

  await closed;
  await expect(tablet.get('/')).rejects.toMatchObject(REFUSED_CONNECTION);
});

it('a stopped nightdokk lets no device in', async () => {
  const { computer, tablet } = await connected();
  expect((await tablet.get('/')).status).toBe(200);

  await computer.stop();

  await expect(tablet.get('/')).rejects.toMatchObject(REFUSED_CONNECTION);
  expect(computer.builds).toHaveLength(1);
  expect(computer.buildsLeft()).toEqual([]);
});

it.each([
  ['network', { network: null }],
  ['site', { buildProblem: 'no site' }],
])('access stays off when it cannot be opened: %s', async (missing, world) => {
  const computer = await startComputer(world);

  const failed = await computer.change(true);

  expect([failed.status, detailIn(failed)]).toEqual([503, `no ${missing}`]);
  expect(await computer.state()).toMatchObject({ enabled: false, problem: null });
  expect(computer.buildsLeft()).toEqual([]);
});

it('a new home address forgets the devices of the old one', async () => {
  const { computer, tablet } = await connected();
  computer.world.network = 'localhost';

  const link = await computer.newLink();

  expect(link.url).toMatch(/^http:\/\/localhost:/);
  expect((await computer.state()).devices).toEqual([]);
  await expect(tablet.get('/')).rejects.toMatchObject(REFUSED_CONNECTION);
});

it.each([null, '192.0.2.1'])('devices keep their access when a new address cannot be opened: %s', async (address) => {
  const { computer, tablet } = await connected();
  computer.world.network = address;

  const refused = await computer.ask('POST', '/links');

  expect(refused.status).toBe(503);
  expect(detailIn(refused)).toMatch(address === null ? /^no network$/ : /^Cannot listen on 192\.0\.2\.1: /);
  expect(await pageOf(tablet)).toBe('the product');
  expect((await computer.state()).devices).toHaveLength(1);
});

it('a new address that cannot be saved is not served, and the old one goes on', async () => {
  const { computer, tablet } = await connected();
  computer.database.runScript("CREATE TRIGGER full BEFORE INSERT ON remote_access BEGIN SELECT RAISE(ABORT, 'disk full'); END");
  computer.world.network = 'localhost';

  expect((await computer.ask('POST', '/links')).status).toBe(500);

  expect(await pageOf(tablet)).toBe('the product');
  const state = await computer.state();
  expect([state.available, state.devices.length]).toEqual([false, 1]);
  expect(state.problem).toBe('Something went wrong. The log of Nightdokk says what');
  computer.database.runScript('DROP TRIGGER full');
  expect(await computer.untilOpen()).toMatchObject({ problem: null, devices: [] });
});

it('an address that cannot be saved leaves no open port', async () => {
  const usualPort = await freePort();
  const computer = await startComputer({ usualPort });
  computer.database.runScript("CREATE TRIGGER full BEFORE INSERT ON remote_access BEGIN SELECT RAISE(ABORT, 'disk full'); END");

  expect((await computer.change(true)).status).toBe(500);

  await expect(askAt(usualPort, '/')).rejects.toMatchObject(REFUSED_CONNECTION);
  computer.database.runScript('DROP TRIGGER full');
  await computer.turnOn();
  expect((await computer.newLink()).url).toContain(`http://127.0.0.1:${String(usualPort)}/`);
});

it.each(['', '0', '0.0.0.0', '::', '0:0:0:0:0:0:0:0', '::ffff:0.0.0.0'])(
  'access never opens on every network at once: "%s"',
  async (network) => {
    const usualPort = await freePort();
    const computer = await startComputer({ network, usualPort });

    expect((await computer.change(true)).status).toBe(500);

    expect((await computer.state()).enabled).toBe(false);
    await expect(askAt(usualPort, '/')).rejects.toMatchObject(REFUSED_CONNECTION);
  },
);

it('a lost build is made again', async () => {
  const { computer, tablet } = await connected();
  const [lost = ''] = computer.builds;
  rmSync(path.join(lost, 'index.html'));
  expect((await tablet.get('/')).status).toBe(404);

  await computer.turnOn();

  expect(await pageOf(tablet)).toBe('the product');
  await computer.stop();
  expect(computer.builds).toHaveLength(2);
  expect(computer.buildsLeft()).toEqual([]);
});

it('turning on twice at once builds once', async () => {
  const computer = await startComputer();

  await Promise.all([computer.turnOn(), computer.turnOn()]);

  expect(computer.builds).toHaveLength(1);
});

it('a link names the device it lets in', async () => {
  const computer = await startComputer();
  await computer.turnOn();
  const unused = await computer.newLink();
  const used = await computer.newLink();
  const visitor = visitorAt(used.url);
  expect((await visitor.ask('POST', visitor.link)).status).toBe(303);

  const ids = (await computer.state()).devices.map(({ id }) => id);

  expect(ids).toEqual([used.device_id]);
  expect(ids).not.toContain(unused.device_id);
});

it('the log keeps no code of a link', async () => {
  const { computer, tablet } = await connected();
  await tablet.get('/other.html');

  expect([computer.log.info, computer.log.warning, computer.log.error].flatMap(({ mock }) => mock.calls)).toEqual([]);
});

it('a stop gives a device the whole time that is left', async () => {
  const { computer, tablet } = await connected();
  const request = tablet.get('/api/slow');
  await computer.slow.asked.promise;

  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const stopped = computer.stop(60_000);
  await expect(tablet.get('/')).rejects.toMatchObject(REFUSED_CONNECTION);
  vi.advanceTimersByTime(59_000);
  computer.slow.answer.resolve(undefined);

  expect((await request).text).toBe('answered');
  await stopped;
});

it('a change that waits at the limit of the stop is still made', async () => {
  const built = Promise.withResolvers<undefined>();
  const computer = await startComputer({ building: built.promise });
  const turnedOn = computer.change(true);
  await computer.untilBuilds(1);
  const arrived = Promise.withResolvers<undefined>();
  const turnOff = Reflect.get(RemoteAccessService.prototype, 'turnOff');
  const watched = vi.spyOn(RemoteAccessService.prototype, 'turnOff').mockImplementation(function (this: RemoteAccessService) {
    const turning = turnOff.call(this);
    arrived.resolve(undefined);
    return turning;
  });
  const turnedOff = computer.change(false);
  await arrived.promise;
  watched.mockRestore();
  const stopped = computer.stop(0);
  built.resolve(undefined);
  const answers = await Promise.all([turnedOn, turnedOff]);
  await stopped;
  expect(answers.map(({ status }) => status)).toEqual([200, 200]);
  expect(computer.database.all(sql`SELECT id FROM remote_access`)).toEqual([]);
});

it('a request during the stop is refused at once and does not open the access again', async () => {
  const { computer, tablet } = await connected();
  const answer = tablet.get('/api/slow');
  await computer.slow.asked.promise;
  const stopped = computer.stop(60_000);

  const asked = [computer.change(true), computer.change(false), computer.ask('POST', '/links')];
  for (const { status, text } of await Promise.all(asked)) {
    expect([status, JSON.parse(text)]).toEqual([503, { detail: 'Nightdokk is stopping' }]);
  }
  computer.slow.answer.resolve(undefined);

  expect((await answer).text).toBe('answered');
  await stopped;
  await expect(tablet.get('/')).rejects.toMatchObject(REFUSED_CONNECTION);
  expect(computer.database.all(sql`SELECT id FROM remote_access`)).toHaveLength(1);
});

it('a stop cuts a device that still waits at the deadline', async () => {
  const { computer, tablet } = await connected();
  const cut = expect(tablet.get('/api/slow')).rejects.toMatchObject({ code: 'ECONNRESET' });
  await computer.slow.asked.promise;

  await computer.stop(50);

  await cut;
});

it('an expired device is deleted when nobody looks', async () => {
  const { computer } = await connected();
  const rows = () => computer.database.all(sql`SELECT id FROM connected_devices`).length;
  await computer.cleanups.next();
  expect(rows()).toBe(1);
  computer.clock.passedMs = 30 * DAY_MS;

  computer.pass('cleanup');
  await computer.cleanups.next();

  expect(rows()).toBe(0);
});

it.each([{ enabled: 'true' }, { enabled: 1 }, {}, { enabled: true, port: 80 }])(
  'only a plain yes or no changes the access: %o',
  async (body) => {
    const computer = await startComputer();

    expect((await computer.ask('PUT', '', { body })).status).toBe(422);
    expect((await computer.state()).enabled).toBe(false);
  },
);
