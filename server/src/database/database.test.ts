import { copyFileSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { expect, it, onTestFinished } from 'vitest';
import { ID, idOf, NOW } from '../test/samples.ts';
import { emptyDatabase, storedSession, temporaryFolder } from '../test/storedSession.ts';
import { Database, isConstraintError, isDatabaseError } from './database.ts';
import { inserted, sql } from './sql.ts';

const themeOf = (database: Database) => database.get(sql`SELECT default_theme FROM settings`)?.default_theme;
const setTheme = (database: Database, theme: string) => database.run(sql`UPDATE settings SET default_theme = ${theme}`);

function errorOf(work: () => unknown): unknown {
  try {
    work();
  } catch (error) {
    return error;
  }
  throw new Error('It did not fail');
}

it('pragmas on new connection', () => {
  const database = new Database(path.join(temporaryFolder(), 'test.db'));
  onTestFinished(() => database.close());
  const pragmas = ['journal_mode', 'foreign_keys', 'auto_vacuum', 'synchronous', 'fullfsync', 'busy_timeout'] as const;
  const queries = {
    journal_mode: sql`PRAGMA journal_mode`,
    foreign_keys: sql`PRAGMA foreign_keys`,
    auto_vacuum: sql`PRAGMA auto_vacuum`,
    synchronous: sql`PRAGMA synchronous`,
    fullfsync: sql`PRAGMA fullfsync`,
    busy_timeout: sql`PRAGMA busy_timeout`,
  };
  expect(pragmas.map((name) => Object.values(database.get(queries[name]) ?? {})[0])).toEqual(['wal', 1, 2, 2, 1, 5000]);
});

it('closing leaves the whole database in one file', () => {
  const folder = temporaryFolder();
  const file = path.join(folder, 'test.db');
  const database = new Database(file);
  database.runScript("CREATE TABLE notes (text TEXT); INSERT INTO notes VALUES ('kept')");
  database.close();
  copyFileSync(file, path.join(folder, 'alone.db'));
  const copy = new Database(path.join(folder, 'alone.db'));
  expect(copy.all(sql`SELECT text FROM notes`)).toEqual([{ text: 'kept' }]);
  copy.close();
});

it('a transaction saves everything and returns what its work returned', () => {
  const database = emptyDatabase();
  const answer = database.transaction(() => {
    setTheme(database, 'first');
    return database.transaction(() => setTheme(database, 'second'));
  });
  expect(answer).toBe(1);
  expect(themeOf(database)).toBe('second');
});

it('a transaction that fails saves nothing, also not what an inner one wrote', () => {
  const database = emptyDatabase();
  const fail = () =>
    database.transaction(() => {
      database.transaction(() => setTheme(database, 'inner'));
      expect(themeOf(database)).toBe('inner');
      throw new Error('stop');
    });
  expect(fail).toThrow('stop');
  expect(themeOf(database)).toBeNull();
  setTheme(database, 'after');
  expect(themeOf(database)).toBe('after');
});

it('a transaction refuses work that returns a promise, and saves nothing of it', async () => {
  const database = emptyDatabase();
  const work = (async () => {
    setTheme(database, 'too early');
    await setImmediate();
  }) as unknown as () => number;
  expect(() => database.transaction(work)).toThrow('must not return a promise');
  expect(themeOf(database)).toBeNull();
  await setImmediate();
});

it('a transaction that SQLite ended after a full disk saves nothing more', () => {
  const database = emptyDatabase();
  database.runScript('CREATE TABLE notes (text TEXT); PRAGMA max_page_count = 1');
  const fill = () => database.runScript("INSERT INTO notes VALUES (printf('%.2000000c', 'x'))");
  const goOnAfterTheError = () =>
    database.transaction(() => {
      setTheme(database, 'before');
      expect(fill).toThrow('full');
      return setTheme(database, 'after');
    });
  expect(goOnAfterTheError).toThrow('SQLite ended this transaction after an error');
  expect(themeOf(database)).toBeNull();
});

it('another connection waits for its turn to write and sees only what is saved', () => {
  const file = path.join(temporaryFolder(), 'test.db');
  const [first, second] = [emptyDatabase(file), emptyDatabase(file)];
  first.transaction(() => {
    setTheme(first, 'not saved yet');
    expect(themeOf(second)).toBeNull();
  });
  expect(themeOf(second)).toBe('not saved yet');
});

it('foreign keys and unique constraints enforced', () => {
  const { database } = storedSession();
  const artifact = { direction: 'agent_output', relative_path: 'a', mime_type: 'b', size_bytes: 1, created_at: NOW };
  const lost = errorOf(() => database.run(sql`INSERT INTO artifacts ${inserted({ id: ID, session_id: idOf(9), ...artifact })}`));
  const snapshot = { id: idOf(2), kind: 'session', payload_json: '{}', created_at: NOW };
  const sha256 = database.get(sql`SELECT sha256 FROM config_snapshots`)?.sha256 ?? null;
  const twice = errorOf(() => database.run(sql`INSERT INTO config_snapshots ${inserted({ ...snapshot, sha256 })}`));
  expect([lost, twice].map(String)).toEqual([
    'Error: FOREIGN KEY constraint failed',
    'Error: UNIQUE constraint failed: config_snapshots.sha256',
  ]);
  expect([lost, twice].map(isConstraintError)).toEqual([true, true]);
});

it('tells an error of the database from others', () => {
  const database = emptyDatabase();
  const missing = errorOf(() => database.runScript('SELECT 1 FROM missing_table'));
  expect([missing, new Error('other'), 'text'].map(isDatabaseError)).toEqual([true, false, false]);
  expect([missing, new Error('other')].map(isConstraintError)).toEqual([false, false]);
});

it('online backup produces valid copy with data', async () => {
  const { database, session } = storedSession();
  const file = path.join(temporaryFolder(), 'backups', 'backup.db');
  const copying = database.backupTo(file);
  setTheme(database, 'saved while it copies');
  await copying;
  const copy = new Database(file);
  expect(copy.get(sql`PRAGMA integrity_check`)).toEqual({ integrity_check: 'ok' });
  expect(copy.all(sql`SELECT id, title FROM sessions`)).toEqual([{ id: session.id, title: session.title }]);
  copy.close();
  expect(themeOf(database)).toBe('saved while it copies');
});

it('a backup that cannot be written fails', async () => {
  const folder = temporaryFolder();
  await expect(emptyDatabase().backupTo(folder)).rejects.toThrow();
});

it('compact gives the space of deleted rows back to the disk', () => {
  const folder = temporaryFolder();
  const file = path.join(folder, 'test.db');
  const database = emptyDatabase(file);
  database.runScript("CREATE TABLE notes (text TEXT); INSERT INTO notes VALUES (printf('%.2000000c', 'x'))");
  database.compact();
  const full = statSync(file).size;
  database.runScript('DELETE FROM notes');
  database.compact();
  expect(full).toBeGreaterThan(2_000_000);
  expect(statSync(file).size).toBeLessThan(full - 1_900_000);
  expect(existsSync(`${file}-wal`) && statSync(`${file}-wal`).size).toBe(0);
});
