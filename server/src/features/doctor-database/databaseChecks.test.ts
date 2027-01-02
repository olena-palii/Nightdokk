import { chmodSync, existsSync, mkdirSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { later } from '../../core/time.ts';
import { Database, lockDatabase } from '../../database/database.ts';
import { migrate } from '../../database/migrations.ts';
import { sql } from '../../database/sql.ts';
import { dailyBackup, DOCTOR_NOW, doctorWorld, examined } from '../../test/doctorWorld.ts';
import { databaseChecks } from './databaseChecks.ts';
import { inspectDatabase } from './probe.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const TODAY = DOCTOR_NOW.slice(0, 10);

it('a failed backup is shown', async () => {
  const world = doctorWorld();
  world.settings.setAutoBackup(true);
  dailyBackup(world, TODAY);
  world.settings.setBackupFailure('quick_check said no');
  const { code, check } = await examined(world);
  expect(code).toBe(1);
  expect(check('backups')).toMatchObject({ status: 'fail', message: 'the last backup failed: quick_check said no' });
});

it('a failed switch-on is shown while backups are off', async () => {
  const world = doctorWorld();
  world.settings.setBackupFailure('no room');
  expect((await examined(world)).check('backups').message).toBe('the last backup failed: no room');
});

it('a missing database warns and is not created', async () => {
  const world = doctorWorld();
  world.files.database = path.join(world.root, 'data/absent.db');
  const { code, check } = await examined(world);
  expect(code).toBe(0);
  expect(check('database')).toMatchObject({ status: 'warn', message: `${world.files.database} does not exist yet` });
  expect(check('backups')).toMatchObject({ status: 'warn', message: 'not checked', fix: 'fix the database first' });
  expect(existsSync(world.files.database)).toBe(false);
});

it('a file that is no database fails', async () => {
  const world = doctorWorld();
  world.files.database = path.join(world.root, 'data/broken.db');
  writeFileSync(world.files.database, 'not a database, '.repeat(100));
  const { code, check } = await examined(world);
  expect(code).toBe(1);
  expect(check('database')).toMatchObject({
    status: 'fail',
    message: `${world.files.database} cannot be read and written: file is not a database`,
  });
  expect(check('backups').status).toBe('warn');
});

it('a database of another program is named and stays as it is', async () => {
  const world = doctorWorld();
  world.files.database = path.join(world.root, 'data/other.db');
  const other = new Database(world.files.database);
  onTestFinished(() => other.close());
  other.runScript('CREATE TABLE notes (text TEXT)');
  const { code, check } = await examined(world);
  expect(code).toBe(1);
  expect(check('database')).toMatchObject({ status: 'fail', message: `${world.files.database} is not a database of this server` });
  expect(other.all(sql`SELECT name FROM sqlite_master`)).toEqual([{ name: 'notes' }]);
});

it('a read-only database fails', async () => {
  const world = doctorWorld();
  chmodSync(world.files.database, 0o400);
  const { code, check } = await examined(world);
  expect(code).toBe(1);
  expect(check('database').status).toBe('fail');
  expect(check('database').message).toContain('cannot be read and written: attempt to write a readonly database');
});

it('the doctor leaves no trace in a database, and no file beside it', async () => {
  const world = doctorWorld();
  const tables = world.stored.all(sql`SELECT name FROM sqlite_master`);
  await examined(world);
  expect(world.stored.all(sql`SELECT name FROM sqlite_master`)).toEqual(tables);

  const folder = path.join(world.root, 'stopped');
  mkdirSync(folder);
  const file = path.join(folder, 'nightdokk.db');
  const stopped = new Database(file);
  migrate(stopped);
  stopped.close();
  expect(inspectDatabase(file)).toMatchObject({ kind: 'current', isInUse: false });
  expect(readdirSync(folder)).toEqual(['nightdokk.db']);
});

describe.each(['DELETE FROM settings', 'DROP TABLE settings'])('a damaged database: %s', (damage) => {
  it('is busy while it is locked', () => {
    const { files, stored } = doctorWorld();
    stored.runScript(damage);
    expect(stored.transaction(() => inspectDatabase(files.database, 0))).toEqual({ kind: 'busy' });
  });

  it('cannot be written while it is read-only', () => {
    const { files, stored } = doctorWorld();
    stored.runScript(damage);
    chmodSync(files.database, 0o400);
    expect(inspectDatabase(files.database)).toEqual({ kind: 'unusable', reason: 'attempt to write a readonly database' });
  });
});

it('an empty file has no migrations yet', async () => {
  const world = doctorWorld();
  world.files.database = path.join(world.root, 'data/empty.db');
  writeFileSync(world.files.database, '');
  const { code, check } = await examined(world);
  expect(code).toBe(1);
  expect(check('database')).toMatchObject({
    status: 'fail',
    message: 'migrations not applied: 001_start.sql',
  });
});

it.each([
  ['a newer one', '999999999999_new.sql', 'migrations unknown to this code: 999999999999_new.sql', 'fail'],
  ['a newer one that this code can read', '001_start.sql', 'is writable and migrated', 'ok'],
])('a database of another version: %s', async (_, needs, message, status) => {
  const world = doctorWorld();
  world.stored.run(sql`INSERT INTO schema_migrations (name, applied_at, needs) VALUES ('999999999999_new.sql', 'now', ${needs})`);
  const { code, check } = await examined(world);
  expect(code).toBe(status === 'ok' ? 0 : 1);
  expect(check('database').status).toBe(status);
  expect(check('database').message).toContain(message);
});

it.each([
  [0, false, 'ok'],
  [1, true, 'ok'],
  [2, false, 'warn'],
  [2, true, 'fail'],
  [null, false, 'fail'],
])('backups must be recent while Nightdokk runs: %s days old, running: %s', async (age, isRunning, status) => {
  const world = doctorWorld();
  world.settings.setAutoBackup(true);
  if (age !== null) dailyBackup(world, later(DOCTOR_NOW, -age * DAY_MS).slice(0, 10));
  if (isRunning) {
    const lock = lockDatabase(world.files.database);
    onTestFinished(() => lock.release());
  }
  const { code, check } = await examined(world);
  expect(check('backups').status).toBe(status);
  expect(code).toBe(status === 'fail' ? 1 : 0);
});

it.each(['2026-02-30', '2027-01-01'])('a backup without a real past date is reported: %s', async (day) => {
  const world = doctorWorld();
  world.settings.setAutoBackup(true);
  dailyBackup(world, TODAY);
  dailyBackup(world, day);
  const { code, check } = await examined(world);
  expect(code).toBe(0);
  expect(check('backups')).toMatchObject({
    status: 'warn',
    message: `newest daily backup is from ${TODAY}; not a past date: daily-${day}.db`,
    fix: `rename or delete them in ${world.files.backups}`,
  });
  expect(check('frontend port').status).toBe('ok');
});

it.each(['2026-02-30', '2027-01-01'])('such a file does not hide stale backups: %s', async (day) => {
  const world = doctorWorld();
  world.settings.setAutoBackup(true);
  dailyBackup(world, day);
  const { code, check } = await examined(world);
  expect(code).toBe(1);
  expect(check('backups')).toMatchObject({
    status: 'fail',
    message: `no daily backup in ${world.files.backups}; not a past date: daily-${day}.db`,
  });
});

it('a folder and a link are no backups, and a backup folder that cannot be read fails', async () => {
  const world = doctorWorld();
  world.settings.setAutoBackup(true);
  mkdirSync(path.join(world.files.backups, `daily-${TODAY}.db`), { recursive: true });
  symlinkSync(world.files.database, path.join(world.files.backups, 'daily-2026-12-20.db'));
  expect((await examined(world)).check('backups').message).toBe(`no daily backup in ${world.files.backups}`);

  world.files.backups = world.files.database;
  expect((await examined(world)).check('backups')).toMatchObject({
    status: 'fail',
    message: `${world.files.database} cannot be read: not a directory`,
    fix: "check the folder's permissions",
  });
});

it('a locked database is busy and not broken', () => {
  const { files, stored } = doctorWorld();
  const [database, backups] = stored.transaction(() => databaseChecks(files, inspectDatabase(files.database, 0), DOCTOR_NOW));
  expect(database).toMatchObject({ status: 'warn', message: `${files.database} is busy with another write` });
  expect(backups.status).toBe('warn');
});
