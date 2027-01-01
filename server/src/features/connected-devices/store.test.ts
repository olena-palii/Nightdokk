import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { Database } from '../../database/database.ts';
import { sql } from '../../database/sql.ts';
import { DAY_MS, MINUTE_MS, newLog, pretendClock } from '../../test/devices.ts';
import { NOW } from '../../test/samples.ts';
import { emptyDatabase, temporaryFolder } from '../../test/storedSession.ts';
import { DeviceRegistry } from './registry.ts';
import { SqliteRemoteAccessStore } from './store.ts';

const HOME = { host: '192.168.1.20', port: 5180 };

function aComputer() {
  const file = path.join(temporaryFolder(), 'test.db');
  const database = emptyDatabase(file);
  const log = newLog();
  const store = new SqliteRemoteAccessStore(database, log);
  store.turnOn(HOME);
  const clock = pretendClock();
  const start = (): DeviceRegistry => {
    const registry = new DeviceRegistry({ clock, store });
    registry.restore();
    return registry;
  };
  const registry = start();
  const connect = (name = 'iPad'): string => registry.redeem(registry.newLink(), name) ?? '';
  return { file, database, log, store, clock, start, registry, connect };
}

const rows = (database: Database): number => database.all(sql`SELECT id FROM connected_devices`).length;

const savedUse = (database: Database): unknown => database.get(sql`SELECT last_seen_at FROM connected_devices`)?.last_seen_at;

const failOn = (database: Database, change: 'UPDATE' | 'DELETE'): void =>
  database.runScript(`CREATE TRIGGER busy BEFORE ${change} ON connected_devices BEGIN SELECT RAISE(ABORT, 'busy'); END`);

it('the address is kept until the access is turned off, and its devices go with it', () => {
  const { database, store, connect } = aComputer();
  connect();
  expect(store.address()).toEqual(HOME);
  store.turnOn({ host: '192.168.1.30', port: 4000 });
  expect(store.address()).toEqual({ host: '192.168.1.30', port: 4000 });
  expect(rows(database)).toBe(0);

  store.turnOff();

  expect(store.address()).toBeNull();
});

it('a new address that cannot be saved keeps the old one and its devices', () => {
  const { database, store, connect } = aComputer();
  connect();
  database.runScript("CREATE TRIGGER full BEFORE INSERT ON remote_access BEGIN SELECT RAISE(ABORT, 'disk full'); END");

  expect(() => store.turnOn({ host: '192.168.1.30', port: 4000 })).toThrow('disk full');

  expect(store.address()).toEqual(HOME);
  expect(rows(database)).toBe(1);
});

it('devices come back in the order they connected, with all that was saved', () => {
  const { clock, registry, start, connect } = aComputer();
  connect('iPhone');
  clock.passedMs = MINUTE_MS;
  connect('iPad');

  const restarted = start().devices();

  expect(restarted.map(({ name }) => name)).toEqual(['iPhone', 'iPad']);
  expect(restarted).toEqual(registry.devices());
});

it('the database holds no token and no link', () => {
  const { file, registry, connect, log } = aComputer();
  const token = connect();
  const code = registry.newLink();
  const digestOf = (secret: string): Buffer => createHash('sha256').update(secret).digest();

  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the test made this file
  const stored = Buffer.concat([file, `${file}-wal`].map((each) => readFileSync(each)));

  expect(stored.includes(digestOf(token))).toBe(true);
  for (const secret of [token, code, digestOf(code), digestOf(code).toString('hex')]) expect(stored.includes(secret)).toBe(false);
  for (const say of Object.values(log)) expect(say).not.toHaveBeenCalled();
});

it('the last use is saved at most every five minutes', () => {
  const { database, clock, registry, connect } = aComputer();
  const token = connect();
  const start = savedUse(database);

  clock.passedMs = 5 * MINUTE_MS - 1;
  expect(registry.recognise(token)).not.toBeNull();
  expect(savedUse(database)).toBe(start);
  expect(registry.devices()[0]?.last_seen_at).toBe(clock.now());

  clock.passedMs = 5 * MINUTE_MS;
  expect(registry.recognise(token)).not.toBeNull();
  expect(savedUse(database)).toBe(clock.now());

  clock.passedMs = 9 * MINUTE_MS;
  registry.recognise(token);
  expect(savedUse(database)).not.toBe(clock.now());
});

it('a last use that cannot be saved does not refuse the device', () => {
  const { database, clock, log, registry, connect } = aComputer();
  const token = connect();
  failOn(database, 'UPDATE');
  clock.passedMs = 5 * MINUTE_MS;

  expect(registry.recognise(token)).not.toBeNull();
  expect(log.warning.mock.calls).toEqual([['The list of connected devices was not brought up to date: busy']]);
});

it('a device that expired while stopped is deleted', () => {
  const { database, clock, start, connect } = aComputer();
  connect();
  expect(rows(database)).toBe(1);
  clock.passedMs = 30 * DAY_MS;

  start();

  expect(rows(database)).toBe(0);
});

it('an expired device is deleted once the database can be written', () => {
  const { database, clock, registry, connect } = aComputer();
  const token = connect();
  failOn(database, 'DELETE');
  clock.passedMs = 30 * DAY_MS;
  expect(registry.devices()).toEqual([]);
  expect(rows(database)).toBe(1);
  database.runScript('DROP TRIGGER busy');

  expect(registry.devices()).toEqual([]);
  expect(rows(database)).toBe(0);
  expect(registry.recognise(token)).toBeNull();
});

it.each(['one', 'all'])('a removal of %s that cannot be saved does not count', (which) => {
  const { database, registry, connect } = aComputer();
  const token = connect();
  const device = registry.recognise(token);
  failOn(database, 'DELETE');

  expect(() => (which === 'one' ? registry.remove(device?.id ?? '') : registry.removeAll())).toThrow('busy');

  expect(device?.removed.aborted).toBe(false);
  expect(registry.recognise(token)).not.toBeNull();
});

it('a mistake in the code is not taken for a busy database', () => {
  const database = new Database(path.join(temporaryFolder(), 'closed.db'));
  database.close();
  const store = new SqliteRemoteAccessStore(database, newLog());
  expect(() => store.noteSeen('00', NOW)).toThrow('not open');
});
