import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { execPath } from 'node:process';
import { DatabaseSync } from 'node:sqlite';
import { expect, it, onTestFinished } from 'vitest';
import { sha256Of } from '../core/project.ts';
import { temporaryFolder } from '../test/storedSession.ts';
import { isLocked, lockDatabase, lockFile, readWithoutTrace } from './database.ts';
import { openDatabase } from './openDatabase.ts';
import { sql } from './sql.ts';

const SLOW = 60_000;
const newFile = () => path.join(temporaryFolder(), 'server', 'nightdokk.db');

function startOwner(file: string, ...moment: string[]) {
  const owner = spawn(execPath, ['--expose-gc', path.join(import.meta.dirname, '../test/databaseOwner.ts'), file, ...moment]);
  onTestFinished(() => void owner.kill('SIGKILL'));
  return owner;
}

it('a second server on the same file is refused until the first one closes', () => {
  const file = newFile();
  expect(isLocked(file)).toBe(false);
  const first = openDatabase(file);
  expect(() => openDatabase(file)).toThrow(`Another Nightdokk is already using ${file}`);
  expect(isLocked(file)).toBe(true);
  first.close();
  expect(isLocked(file)).toBe(false);
  openDatabase(file).close();
});

it(
  'a server that only keeps its database holds the lock also after its memory is cleaned, and a killed one frees it at once',
  { timeout: SLOW },
  async () => {
    const file = newFile();
    const owner = startOwner(file);
    await once(owner.stdout, 'data');
    expect(isLocked(file)).toBe(true);
    expect(() => openDatabase(file)).toThrow('Another Nightdokk is already using');
    owner.kill('SIGKILL');
    await once(owner, 'exit');
    expect(isLocked(file)).toBe(false);
    openDatabase(file).close();
  },
);

it('a crash in the middle of a write leaves nothing behind', { timeout: SLOW }, async () => {
  const file = newFile();
  const [, signal] = (await once(startOwner(file, 'in the middle of a write'), 'exit')) as [number | null, string | null];
  expect(signal).toBe('SIGKILL');
  const { database, close } = openDatabase(file);
  expect(database.get(sql`SELECT default_theme FROM settings`)).toEqual({ default_theme: null });
  expect(database.get(sql`PRAGMA integrity_check`)).toEqual({ integrity_check: 'ok' });
  close();
});

const PYTHON_SCHEMA = path.join(import.meta.dirname, '../../../backend/src/nightdokk/adapters/sqlite/schema.sql');

function writeOldDatabase(file: string) {
  mkdirSync(path.dirname(file), { recursive: true });
  const old = new DatabaseSync(file);
  old.exec('PRAGMA journal_mode = WAL');
  old.exec(readFileSync(PYTHON_SCHEMA, 'utf-8'));
  old.exec("INSERT INTO schema_migrations VALUES ('001_initial.sql', '2026-12-11')");
  return old;
}

const contentOf = (folder: string) => readdirSync(folder).map((name) => [name, sha256Of(readFileSync(path.join(folder, name), 'latin1'))]);

it('refuses the database of the Python server and changes nothing', () => {
  const folder = temporaryFolder();
  const file = path.join(folder, 'nightdokk.db');
  writeOldDatabase(file).close();
  const before = contentOf(folder);
  expect(() => openDatabase(file)).toThrow(`${file} is not a database of this server, so it stays as it is`);
  expect(contentOf(folder)).toEqual(before);
});

it('refuses the database of a Python server that still runs', () => {
  const file = path.join(temporaryFolder(), 'nightdokk.db');
  const old = writeOldDatabase(file);
  onTestFinished(() => old.close());
  const before = readFileSync(`${file}-wal`);
  expect(before.length).toBeGreaterThan(0);
  const link = path.join(temporaryFolder(), 'link.db');
  symlinkSync(file, link);
  for (const name of [file, link]) expect(() => openDatabase(name)).toThrow('is not a database of this server');
  expect(readFileSync(`${file}-wal`).equals(before)).toBe(true);
});

it.each([
  ['a table of another program', (file: string) => new DatabaseSync(file).exec('CREATE TABLE state (id INTEGER)')],
  ['only a view', (file: string) => new DatabaseSync(file).exec('CREATE VIEW one AS SELECT 1')],
  ['no database at all', (file: string) => writeFileSync(file, 'A letter to a friend, long enough to be more than a header. '.repeat(20))],
])('refuses a file with %s and changes nothing', (_, write) => {
  const folder = temporaryFolder();
  const file = path.join(folder, 'other.db');
  write(file);
  const before = contentOf(folder);
  expect(() => openDatabase(file)).toThrow(/is not a database/);
  expect(contentOf(folder)).toEqual(before);
});

it('a link to the database leads to the same lock', () => {
  const file = newFile();
  const link = path.join(path.dirname(path.dirname(file)), 'link.db');
  const first = openDatabase(file);
  symlinkSync(file, link);
  expect(isLocked(link)).toBe(true);
  expect(() => openDatabase(link)).toThrow('Another Nightdokk is already using');
  first.close();
});

it('a link to a database that does not exist yet keeps the same lock once it exists', () => {
  const folder = temporaryFolder();
  const link = path.join(folder, 'link.db');
  mkdirSync(path.join(folder, 'real'));
  symlinkSync(path.join('real', 'nightdokk.db'), link);
  const first = openDatabase(link);
  expect(isLocked(link)).toBe(true);
  expect(isLocked(path.join(folder, 'real', 'nightdokk.db'))).toBe(true);
  expect(() => openDatabase(link)).toThrow('Another Nightdokk is already using');
  first.close();
});

it('a moment in which another program looks at the lock does not refuse a start', { timeout: SLOW }, async () => {
  const file = newFile();
  openDatabase(file).close();
  const program = `
    const { DatabaseSync } = require('node:sqlite');
    const look = new DatabaseSync(process.argv[1], { readOnly: true });
    look.exec('BEGIN; SELECT name FROM sqlite_master');
    process.stdout.write('looking');
    setTimeout(() => look.close(), 100);
  `;
  const other = spawn(execPath, ['-e', program, lockFile(file)]);
  await once(other.stdout, 'data');
  openDatabase(file).close();
});

it('starts beside the old file, which stays as it is', () => {
  const data = temporaryFolder();
  const old = path.join(data, 'nightdokk.db');
  writeOldDatabase(old).close();
  const before = readFileSync(old);
  const { database, close } = openDatabase(path.join(data, 'server', 'nightdokk.db'));
  database.run(sql`UPDATE settings SET default_theme = 'new'`);
  close();
  expect(readFileSync(old).equals(before)).toBe(true);
  expect(readdirSync(data).sort()).toEqual(['nightdokk.db', 'server']);
});

const objectsOf = (file: string) => [
  ...readWithoutTrace(file, sql`SELECT name, sql FROM sqlite_master ORDER BY name`),
  ...readWithoutTrace(file, sql`SELECT name, applied_at, needs FROM schema_migrations ORDER BY name`),
];

function newerDatabase(): string {
  const file = newFile();
  openDatabase(file).close();
  const newer = new DatabaseSync(file);
  newer.exec("INSERT INTO schema_migrations VALUES ('002_later.sql', '2027-01-02', '002_later.sql')");
  newer.close();
  return file;
}

it('a database that this version does not know stays unchanged, and the lock is free again', () => {
  const file = newerDatabase();
  const before = objectsOf(file);
  expect(() => openDatabase(file)).toThrow('does not know 002_later.sql');
  expect(objectsOf(file)).toEqual(before);
  expect(isLocked(file)).toBe(false);
});

it('the database is compared only while no other backend can change it', () => {
  const file = newerDatabase();
  const lock = lockDatabase(file);
  expect(() => openDatabase(file)).toThrow('Another Nightdokk is already using');
  lock.release();
  expect(() => openDatabase(file)).toThrow('does not know 002_later.sql');
});
