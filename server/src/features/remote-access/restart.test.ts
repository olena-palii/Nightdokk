import { once } from 'node:events';
import { createServer } from 'node:net';
import path from 'node:path';
import { expect, it, onTestFinished } from 'vitest';
import type { Database } from '../../database/database.ts';
import { sql } from '../../database/sql.ts';
import { DAY_MS } from '../../test/devices.ts';
import { API, type Computer, type ConnectedTablet, startComputer, type State, type World } from '../../test/remoteAccess.ts';
import { emptyDatabase, temporaryFolder } from '../../test/storedSession.ts';

const REFUSED_CONNECTION = { code: 'ECONNREFUSED' };
const ENDINGS = ['stop', 'crash'] as const;
type Ending = (typeof ENDINGS)[number];

async function connected(): Promise<{ first: Computer; tablet: ConnectedTablet }> {
  const first = await startComputer();
  await first.turnOn();
  return { first, tablet: await first.connect() };
}

async function end(computer: Computer, ending: Ending = 'stop'): Promise<Database> {
  if (ending === 'stop') {
    await computer.stop();
    return computer.database;
  }
  const left = path.join(temporaryFolder(), 'left.db');
  computer.database.runScript(`VACUUM INTO '${left}'`);
  await computer.stop();
  return emptyDatabase(left);
}

const startAgain = (database: Database, world: Partial<World> = {}) => startComputer(world, database);

const savedDevices = (database: Database): number => database.all(sql`SELECT id FROM connected_devices`).length;
const savedAccess = (database: Database): number => database.all(sql`SELECT id FROM remote_access`).length;

const isLetIn = async (tablet: ConnectedTablet): Promise<boolean> => (await tablet.get('/')).status === 200;

async function takePort(port: number): Promise<void> {
  const other = createServer();
  onTestFinished(() => void other.close());
  await once(other.listen(port, '127.0.0.1'), 'listening');
}

it.each(ENDINGS)('a device stays connected after a restart: %s', async (ending) => {
  const { first, tablet } = await connected();
  const before = await first.state();

  const database = await end(first, ending);
  await expect(tablet.get('/')).rejects.toMatchObject(REFUSED_CONNECTION);
  const after = await (await startAgain(database)).untilOpen();

  expect((await tablet.get('/')).text).toBe('the product');
  expect(after).toMatchObject({ enabled: true, available: true, problem: null });
  expect(after.devices).toEqual(before.devices);
  expect(after.devices).toHaveLength(1);
});

it('the thirty days do not start over', async () => {
  const { first, tablet } = await connected();
  const second = await startAgain(await end(first), { passedMs: 29 * DAY_MS });
  await second.untilOpen();
  expect(await isLetIn(tablet)).toBe(true);

  second.clock.passedMs = 30 * DAY_MS;

  expect(await isLetIn(tablet)).toBe(false);
  expect((await second.state()).devices).toEqual([]);
  expect(savedDevices(second.database)).toBe(0);
});

type Change = 'remove all' | 'disconnect' | 'turn off';
const removals: Record<Change, (computer: Computer, gone: ConnectedTablet) => ReturnType<Computer['ask']>> = {
  'remove all': (computer) => computer.ask('DELETE', '/devices'),
  disconnect: (_computer, gone) => gone.ask('DELETE', `${API}/devices/current`),
  'turn off': (computer) => computer.change(false),
};
const CHANGES = Object.keys(removals) as Change[];

it.each(CHANGES.flatMap((change) => ENDINGS.map((ending) => [change, ending] as const)))(
  'what was removed stays removed: %s, %s',
  async (change, ending) => {
    const { first, tablet: kept } = await connected();
    const gone = await first.connect();
    expect((await removals[change](first, gone)).status).toBe(200);

    const second = await startAgain(await end(first, ending));

    if (change === 'turn off') {
      expect((await second.state()).enabled).toBe(false);
      expect(savedDevices(second.database)).toBe(0);
      expect(second.builds).toEqual([]);
      return;
    }
    await second.untilOpen();
    expect(await isLetIn(gone)).toBe(false);
    expect(await isLetIn(kept)).toBe(change === 'disconnect');
  },
);

it.each(['remove all', 'turn off'] as const)('a removal that cannot be saved is not reported as done: %s', async (change) => {
  const { first, tablet } = await connected();
  for (const table of ['remote_access', 'connected_devices']) {
    first.database.runScript(`CREATE TRIGGER keep_${table} BEFORE DELETE ON ${table} BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
  }

  expect((await removals[change](first, tablet)).status).toBe(500);

  expect(String(first.log.error.mock.calls[0]?.[1])).toContain('disk full');
  const state = await first.state();
  expect([state.enabled, state.devices.length]).toEqual([true, 1]);
  expect(await isLetIn(tablet)).toBe(true);
});

it('access waits for the home network and keeps the devices', async () => {
  const { first, tablet } = await connected();
  const second = await startAgain(await end(first), { network: null });
  const waiting = await second.untilItFails();
  expect(waiting).toMatchObject({ problem: 'no network', enabled: true, available: false, retryMs: 10_000 });
  expect(waiting.devices).toHaveLength(1);

  second.world.network = '127.0.0.1';

  expect((await second.untilOpen()).problem).toBeNull();
  expect(await isLetIn(tablet)).toBe(true);
});

it('a new address at startup forgets the devices for good', async () => {
  const { first, tablet } = await connected();
  const second = await startAgain(await end(first), { network: 'localhost' });
  expect((await second.untilOpen()).devices).toEqual([]);

  const third = await startAgain(await end(second, 'crash'));

  expect((await third.untilOpen()).devices).toEqual([]);
  await expect(tablet.get('/')).rejects.toMatchObject(REFUSED_CONNECTION);
});

it('access waits for its old port', async () => {
  const { first, tablet } = await connected();
  const database = await end(first);
  const other = createServer();
  await once(other.listen(tablet.port, '127.0.0.1'), 'listening');
  const second = await startAgain(database);
  const waiting = await second.untilItFails();
  expect(waiting.problem).toBe(
    `Another program uses port ${String(tablet.port)}, which your devices know. ` +
      'Close it, or turn remote access off and on to get another port',
  );
  expect([waiting.available, waiting.devices.length]).toEqual([false, 1]);

  await once(other.close(), 'close');

  await second.untilOpen();
  expect(await isLetIn(tablet)).toBe(true);
});

it('turning off and on leaves a taken port', async () => {
  const { first, tablet } = await connected();
  const database = await end(first);
  await takePort(tablet.port);
  const second = await startAgain(database, { usualPort: tablet.port });
  await second.untilItFails();

  await second.change(false);
  const state = await second.turnOn();

  expect([state.available, state.devices]).toEqual([true, []]);
  const connectedAgain = await second.connect();
  expect(connectedAgain.port).not.toBe(tablet.port);
  expect(await isLetIn(connectedAgain)).toBe(true);
});

it('a site that cannot be built is built later', async () => {
  const { first, tablet } = await connected();
  const second = await startAgain(await end(first), { buildProblem: 'no site' });
  expect(await second.untilItFails()).toMatchObject({ problem: 'no site', available: false, retryMs: 300_000 });

  second.world.buildProblem = null;

  await second.untilOpen();
  expect(await isLetIn(tablet)).toBe(true);
});

it('nightdokk starts and stops while the site is not open', async () => {
  const { first } = await connected();
  const second = await startAgain(await end(first), { network: null });
  expect(await second.untilItFails()).toMatchObject({ enabled: true, available: false });

  await second.stop();
  second.world.network = '127.0.0.1';
  second.pass('retry');

  expect(savedAccess(second.database)).toBe(1);
  const third = await startAgain(second.database, { network: null });
  expect(await third.untilItFails()).toMatchObject({ enabled: true });
  expect([second.openings.count(), second.builds]).toEqual([1, []]);
});

it('a stop while the access is being opened leaves nothing open and keeps it on', async () => {
  const { first, tablet } = await connected();
  const built = Promise.withResolvers<undefined>();
  const second = await startAgain(await end(first), { building: built.promise });
  await second.untilBuilds(1);
  expect(await second.state()).toMatchObject({ enabled: true, available: false, problem: null });

  const stopped = second.stop();
  built.resolve(undefined);
  await stopped;
  await Promise.allSettled(second.openings.running);

  expect(second.buildsLeft()).toEqual([]);
  await expect(tablet.get('/')).rejects.toMatchObject(REFUSED_CONNECTION);
  expect(savedAccess(second.database)).toBe(1);
});

it('access turned off while it waits is not opened later', async () => {
  const { first } = await connected();
  const second = await startAgain(await end(first), { network: null });
  await second.untilItFails();
  const tries = second.openings.count();

  const off = JSON.parse((await second.change(false)).text) as State;
  second.world.network = '127.0.0.1';
  second.pass('retry');

  expect([off.enabled, off.problem]).toEqual([false, null]);
  expect((await second.state()).available).toBe(false);
  expect(second.openings.count()).toBe(tries);
  expect(second.builds).toEqual([]);
});

it('a network lost while running is shown and tried again', async () => {
  const { first: running, tablet } = await connected();
  running.world.network = null;

  expect((await running.ask('POST', '/links')).status).toBe(503);
  const lost = await running.untilItFails();
  expect(lost).toMatchObject({ available: false, problem: 'no network', retryMs: 10_000 });
  expect(lost.devices).toHaveLength(1);
  running.world.network = '127.0.0.1';

  expect((await running.untilOpen()).problem).toBeNull();
  expect(await isLetIn(tablet)).toBe(true);
});

it('a stop ends an open stream and keeps its device', async () => {
  const { first, tablet } = await connected();
  const stream = await tablet.open('/api/stream');
  await once(stream, 'data');
  const cut = once(stream.resume(), 'error');

  const database = await end(first);

  expect(await cut).toMatchObject([{ code: 'ECONNRESET' }]);
  await (await startAgain(database)).untilOpen();
  expect(await isLetIn(tablet)).toBe(true);
});

it('a retry that waits while the same access is opened does not try again', async () => {
  const { first } = await connected();
  const second = await startAgain(await end(first), { buildProblem: 'no site' });
  await second.untilItFails();
  const built = Promise.withResolvers<undefined>();
  second.world.building = built.promise;
  const asked = second.change(true);
  await second.untilBuilds(2);

  second.pass('retry');
  await second.state();
  built.resolve(undefined);

  expect((await asked).status).toBe(503);
  await second.untilItFails();
  await second.untilQuiet();
  expect(second.openings.count()).toBe(2);
});

it.each([true, false])('a lost network does not wait for an earlier build problem: %s', async (workedMeanwhile) => {
  const { first } = await connected();
  const second = await startAgain(await end(first), { buildProblem: 'no site' });
  expect((await second.untilItFails()).retryMs).toBe(300_000);
  second.world.buildProblem = null;
  if (workedMeanwhile) {
    expect((await second.ask('POST', '/links')).status).toBe(201);
    second.pass('retry');
    await second.untilQuiet();
    expect(second.openings.count()).toBe(2);
  }
  second.world.network = null;

  expect((await second.ask('POST', '/links')).status).toBe(503);

  expect(await second.untilItFails()).toMatchObject({ problem: 'no network', retryMs: 10_000 });
  second.world.network = '127.0.0.1';
  await second.untilOpen();
});

it('the state names the link that still works', async () => {
  const { first: running } = await connected();
  expect((await running.state()).unused_link).toBeNull();
  await running.newLink();
  const link = (await running.newLink()).device_id;
  expect((await running.state()).unused_link).toBe(link);
  running.world.network = null;
  expect((await running.ask('POST', '/links')).status).toBe(503);
  expect((await running.untilItFails()).unused_link).toBe(link);

  running.world.network = 'localhost';

  expect((await running.untilOpen()).unused_link).toBeNull();
});

it('an address that changes during the build is noticed', async () => {
  const { first, tablet } = await connected();
  const second = await startAgain(await end(first), { networkAfterBuild: 'localhost' });

  expect((await second.untilOpen()).devices).toEqual([]);
  await expect(tablet.get('/')).rejects.toMatchObject(REFUSED_CONNECTION);
});
