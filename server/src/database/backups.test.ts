import { mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { BackupFailedError } from '../core/errors.ts';
import { later, type Time, timeOf } from '../core/time.ts';
import { ID, NOW } from '../test/samples.ts';
import { storedSession, temporaryFolder } from '../test/storedSession.ts';
import { DailyBackups } from './backups.ts';
import { Database } from './database.ts';
import { SqliteRetentionRepository } from './retention.ts';
import { SqliteSessionRepository } from './sessions.ts';
import { sql } from './sql.ts';

const DAY = 24 * 60 * 60 * 1000;
const log = { info: () => undefined, warning: () => undefined, error: () => undefined };

function world() {
  const { database, session } = storedSession();
  const folder = path.join(temporaryFolder(), 'backups');
  const clock = { now: NOW };
  const repository = new SqliteRetentionRepository(database, log);
  const backups = new DailyBackups(repository, folder, () => clock.now);
  return { database, session, folder, clock, repository, backups };
}

const copiesIn = (folder: string) => new Map(readdirSync(folder).map((name) => [name, readFileSync(path.join(folder, name), 'latin1')]));

const damage = (database: Database) =>
  database.runScript(`
    CREATE TABLE damaged (value INTEGER CHECK (value > 0));
    PRAGMA ignore_check_constraints = ON;
    INSERT INTO damaged VALUES (-1);
  `);

it('rotates online backups by day and iso week', async () => {
  const { session, folder, backups } = world();
  for (const day of [...Array(35).keys(), 34]) await backups.backUpIfOn(later(NOW, day * DAY));
  const daily = ['08', '09', '10', '11', '12', '13', '14'].map((day) => `daily-2027-01-${day}.db`);
  const weekly = ['2026-W52', '2026-W53', '2027-W01', '2027-W02'].map((week) => `weekly-${week}.db`);
  expect(readdirSync(folder).sort()).toEqual([...daily, ...weekly]);
  for (const name of ['daily-2027-01-14.db', 'weekly-2026-W52.db']) {
    const copy = new Database(path.join(folder, name));
    expect(copy.get(sql`PRAGMA integrity_check`)).toEqual({ integrity_check: 'ok' });
    expect(new SqliteSessionRepository(copy).getSession(ID)).toEqual(session);
    copy.close();
  }
});

it.each([
  ['2024-12-30T00:00:00Z', '2025-W01'],
  ['2027-01-03T23:59:59.999Z', '2026-W53'],
  ['2027-01-04T00:00:00Z', '2027-W01'],
  ['2022-01-01T12:00:00Z', '2021-W52'],
  ['2026-06-15T12:00:00Z', '2026-W25'],
])('the copy of the week at %s is the one of %s', async (now, week) => {
  const { folder, backups } = world();
  await backups.backUpIfOn(timeOf(new Date(now)));
  expect(readdirSync(folder).sort()).toEqual([`daily-${now.slice(0, 10)}.db`, `weekly-${week}.db`]);
});

it('only copies with their own names are removed, and no folders or links', async () => {
  const { folder, backups } = world();
  mkdirSync(path.join(folder, 'daily-2026-01-01.db'), { recursive: true });
  for (const name of ['notes.txt', 'daily-2026-01-02.db.old', 'schema-001-0a1b2c3d.db', 'target'])
    writeFileSync(path.join(folder, name), name);
  symlinkSync(path.join(folder, 'target'), path.join(folder, 'daily-2026-01-03.db'));
  const others = readdirSync(folder);
  for (let day = 1; day <= 8; day += 1) writeFileSync(path.join(folder, `daily-2026-11-0${String(day)}.db`), 'older');
  await backups.backUpIfOn(NOW);
  const kept = ['03', '04', '05', '06', '07', '08'].map((day) => `daily-2026-11-${day}.db`);
  expect(readdirSync(folder).sort()).toEqual([...others, ...kept, 'daily-2026-12-11.db', 'weekly-2026-W50.db'].sort());
});

it('a new installation beside old copies has backups on', () => {
  const { folder, backups } = world();
  mkdirSync(folder);
  writeFileSync(path.join(folder, 'daily-2026-12-01.db'), '');
  expect(backups.backupState()).toEqual({ enabled: true, failure: null });
});

it('makes no copy while backups are off, and a second one on the same day changes nothing', async () => {
  const { database, folder, repository, backups } = world();
  repository.setAutoBackup(false);
  await backups.backUpIfOn(NOW);
  expect(() => readdirSync(folder)).toThrow('ENOENT');
  repository.setAutoBackup(true);
  await backups.backUpIfOn(NOW);
  const first = copiesIn(folder);
  database.run(sql`UPDATE settings SET default_theme = 'new'`);
  await backups.setAutoBackup(true);
  expect(copiesIn(folder)).toEqual(first);
});

it('lost settings fail instead of counting as switched off', async () => {
  const { database, folder, backups } = world();
  database.run(sql`DELETE FROM settings`);
  expect(() => backups.backupState()).toThrow('lost its settings');
  await expect(backups.backUpIfOn(NOW)).rejects.toThrow('lost its settings');
  await expect(backups.setAutoBackup(true)).rejects.toThrow('lost its settings');
  expect(() => readdirSync(folder)).toThrow('ENOENT');
});

it('switching on again makes a new copy of today', async () => {
  const { database, folder, backups } = world();
  await backups.setAutoBackup(true);
  await backups.setAutoBackup(false);
  expect(backups.backupState()).toEqual({ enabled: false, failure: null });
  database.run(sql`UPDATE settings SET default_theme = 'new'`);
  await backups.setAutoBackup(true);
  const themes = ['daily-2026-12-11.db', 'weekly-2026-W50.db'].map((name) => {
    const copy = new Database(path.join(folder, name));
    const theme = copy.get(sql`SELECT default_theme FROM settings`)?.default_theme;
    copy.close();
    return theme;
  });
  expect(themes).toEqual(['new', null]);
});

it('a copy that fails the check replaces and removes nothing', async () => {
  const { database, folder, clock, backups } = world();
  await backups.setAutoBackup(true);
  for (let day = 1; day <= 7; day += 1) writeFileSync(path.join(folder, `daily-2026-11-0${String(day)}.db`), 'older');
  const good = copiesIn(folder);
  damage(database);
  clock.now = later(NOW, DAY);
  await expect(backups.setAutoBackup(true)).rejects.toThrow(BackupFailedError);
  await expect(backups.backUpIfOn(clock.now)).rejects.toThrow('quick_check');
  expect(copiesIn(folder)).toEqual(good);
  expect(backups.backupState().failure).toContain('quick_check: CHECK constraint failed in damaged');
});

it('a copy that fails the check does not replace the one of today', async () => {
  const { database, folder, backups } = world();
  await backups.setAutoBackup(true);
  await backups.setAutoBackup(false);
  const good = copiesIn(folder);
  damage(database);
  await expect(backups.setAutoBackup(true)).rejects.toThrow('quick_check');
  expect(copiesIn(folder)).toEqual(good);
  expect(backups.backupState().enabled).toBe(false);
});

it.each([true, false])('a shown failure ends with a good copy or with switching off: %s', async (enabled) => {
  const { folder, backups } = world();
  await backups.setAutoBackup(false);
  writeFileSync(folder, 'not a folder');
  await expect(backups.setAutoBackup(true)).rejects.toThrow(BackupFailedError);
  expect(backups.backupState()).toEqual({
    enabled: false,
    failure: expect.stringContaining('The backup folder could not be written: EEXIST') as string,
  });
  rmSync(folder);
  await backups.setAutoBackup(enabled);
  expect(backups.backupState()).toEqual({ enabled, failure: null });
});

it('a failure that cannot be saved is still shown until a copy succeeds', async () => {
  const { database, folder, backups } = world();
  await backups.setAutoBackup(false);
  writeFileSync(folder, 'not a folder');
  database.runScript('PRAGMA query_only = ON');
  await expect(backups.setAutoBackup(true)).rejects.toThrow(BackupFailedError);
  database.runScript('PRAGMA query_only = OFF');
  expect(backups.backupState().failure).toContain('could not be written');
  rmSync(folder);
  await backups.setAutoBackup(true);
  expect(backups.backupState()).toEqual({ enabled: true, failure: null });
});

it('a good copy of the night ends a shown failure', async () => {
  const { folder, backups } = world();
  writeFileSync(folder, 'not a folder');
  await expect(backups.backUpIfOn(NOW)).rejects.toThrow(BackupFailedError);
  expect(backups.backupState().failure).not.toBeNull();
  rmSync(folder);
  await backups.backUpIfOn(NOW);
  expect(backups.backupState()).toEqual({ enabled: true, failure: null });
});

it('a switch off that cannot be saved keeps the failure shown', async () => {
  const { database, folder, backups } = world();
  await backups.setAutoBackup(false);
  writeFileSync(folder, 'not a folder');
  await expect(backups.setAutoBackup(true)).rejects.toThrow(BackupFailedError);
  database.runScript('PRAGMA query_only = ON');
  await expect(backups.setAutoBackup(false)).rejects.toThrow('readonly');
  expect(backups.backupState().failure).not.toBeNull();
});

it('an error that is not about the copy is passed on and not shown as a failed backup', async () => {
  const { repository, backups } = world();
  vi.spyOn(repository, 'backupTo').mockRejectedValueOnce(new Error('a mistake in the code'));
  await expect(backups.backUpIfOn(NOW)).rejects.toThrow('a mistake in the code');
  expect(backups.backupState().failure).toBeNull();
});

function slowCopy(repository: SqliteRetentionRepository) {
  const copying = Promise.withResolvers<undefined>();
  const end = Promise.withResolvers<undefined>();
  vi.spyOn(repository, 'backupTo').mockImplementationOnce(() => {
    copying.resolve(undefined);
    return end.promise;
  });
  return { started: copying.promise, fail: () => end.reject(new BackupFailedError('the disk is full')) };
}

it('switching off during a copy that fails leaves no failure, no change and no rest of the copy', async () => {
  const { folder, repository, backups } = world();
  const copy = slowCopy(repository);
  const on = backups.setAutoBackup(true);
  await copy.started;
  const off = backups.setAutoBackup(false);
  copy.fail();
  await expect(on).rejects.toThrow('the disk is full');
  await off;
  expect(backups.backupState()).toEqual({ enabled: false, failure: null });
  expect(readdirSync(folder)).toEqual([]);
});

it('the night asks whether backups are on only when its turn comes', async () => {
  const { folder, repository, backups } = world();
  const copy = slowCopy(repository);
  const on = backups.setAutoBackup(true);
  await copy.started;
  const off = backups.setAutoBackup(false);
  const night = backups.backUpIfOn(NOW);
  copy.fail();
  await expect(on).rejects.toThrow('the disk is full');
  await Promise.all([off, night]);
  expect(readdirSync(folder)).toEqual([]);
});

it('compacting waits for a running copy', async () => {
  const { repository, backups } = world();
  const order: string[] = [];
  const compact = vi.spyOn(repository, 'compact').mockImplementation(() => void order.push('compacted'));
  const copy = slowCopy(repository);
  const night = backups.backUpIfOn(NOW).catch(() => order.push('copy ended'));
  await copy.started;
  const compacting = backups.compact();
  expect(compact).not.toHaveBeenCalled();
  copy.fail();
  await Promise.all([night, compacting]);
  expect(order.sort()).toEqual(['compacted', 'copy ended']);
  compact.mockRestore();
  await backups.compact();
});

it('the time of a copy is the time at which its turn comes', async () => {
  const { folder, clock, repository, backups } = world();
  const copy = slowCopy(repository);
  const night = backups.backUpIfOn(clock.now);
  await copy.started;
  const on = backups.setAutoBackup(true);
  const tomorrow: Time = later(NOW, DAY);
  clock.now = tomorrow;
  copy.fail();
  await expect(night).rejects.toThrow();
  await on;
  expect(readdirSync(folder).sort()).toEqual(['daily-2026-12-12.db', 'weekly-2026-W50.db']);
});
