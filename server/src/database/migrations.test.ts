import { readdirSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { emptyDatabase, temporaryFolder } from '../test/storedSession.ts';
import { Database } from './database.ts';
import { migrate, type Migration, MIGRATIONS, MIGRATIONS_FOLDER } from './migrations.ts';
import { openDatabase } from './openDatabase.ts';
import { sql } from './sql.ts';

const NOTES: Migration = {
  name: '002_notes.sql',
  needs: '001_start.sql',
  script: 'CREATE TABLE notes (project_id TEXT REFERENCES projects(id))',
};
const REMOVAL: Migration = { name: '003_no_notes.sql', needs: '002_notes.sql', script: 'DROP TABLE notes' };

const tablesOf = (database: Database) =>
  database.all(sql`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).map(({ name }) => name);
const namesOf = (database: Database) => database.all(sql`SELECT name FROM schema_migrations ORDER BY name`).map(({ name }) => name);

it('migrate is idempotent and creates all tables', () => {
  const database = new Database(path.join(temporaryFolder(), 'test.db'));
  expect(migrate(database)).toEqual(['001_start.sql']);
  expect(migrate(database)).toEqual([]);
  expect(tablesOf(database)).toEqual([
    'agent_starts',
    'artifacts',
    'config_snapshots',
    'connected_devices',
    'events',
    'issue_tags',
    'issues',
    'limit_windows',
    'network_reports',
    'nodes',
    'orchestrator_runs',
    'projects',
    'provider_sign_ins',
    'remote_access',
    'run_approvals',
    'run_comments',
    'run_commits',
    'run_copies',
    'run_heads',
    'run_pull_requests',
    'run_returns',
    'run_tags',
    'schema_migrations',
    'session_actions',
    'session_resource_usage',
    'sessions',
    'settings',
    'token_usage',
    'usage_totals',
  ]);
  database.close();
});

it('a new database makes daily backups', () => {
  expect(emptyDatabase().all(sql`SELECT id, auto_backup, default_theme, backup_failure FROM settings`)).toEqual([
    { id: 1, auto_backup: 1, default_theme: null, backup_failure: null },
  ]);
});

it('every file of the folder is a migration, numbered without a gap, and needs itself or an earlier one', () => {
  const names = MIGRATIONS.map(({ name }) => name);
  expect(readdirSync(MIGRATIONS_FOLDER).sort()).toEqual(names);
  expect(names.map((name) => /^(\d{3})_[a-z0-9_]+\.sql$/.exec(name)?.[1])).toEqual(
    names.map((_, index) => String(index + 1).padStart(3, '0')),
  );
  expect(MIGRATIONS.filter(({ needs }, index) => !names.slice(0, index + 1).includes(needs))).toEqual([]);
});

it('a second migration waits for the copy before it and the other steps of its guide', () => {
  const message = 'Do the steps in "A later migration" of docs/development.md first, then replace this test with theirs';
  expect(MIGRATIONS.length, message).toBe(1);
});

it('a later migration applies to an existing database', () => {
  const database = emptyDatabase();
  expect(migrate(database, [...MIGRATIONS, NOTES, REMOVAL])).toEqual(['002_notes.sql', '003_no_notes.sql']);
  expect(migrate(database, [...MIGRATIONS, NOTES, REMOVAL])).toEqual([]);
  expect(namesOf(database)).toEqual(['001_start.sql', '002_notes.sql', '003_no_notes.sql']);
  expect(tablesOf(database)).not.toContain('notes');
});

it('a failed migration leaves neither its tables nor its record', () => {
  const database = emptyDatabase();
  const broken = { ...NOTES, script: 'CREATE TABLE half_done (id TEXT); INSERT INTO missing_table VALUES (1)' };
  expect(() => migrate(database, [...MIGRATIONS, broken])).toThrow('missing_table');
  expect(tablesOf(database)).not.toContain('half_done');
  expect(namesOf(database)).toEqual(['001_start.sql']);
});

it('a first start that fails leaves an empty database, which the next start fills', () => {
  const file = path.join(temporaryFolder(), 'test.db');
  const database = new Database(file);
  expect(() => migrate(database, [{ ...NOTES, name: '001_start.sql', script: 'INSERT INTO missing_table VALUES (1)' }])).toThrow(
    'missing_table',
  );
  expect(tablesOf(database)).toEqual([]);
  database.close();
  const { database: next, close } = openDatabase(file);
  expect(namesOf(next)).toEqual(['001_start.sql']);
  close();
});

it('an older version opens a newer database only if it knows what the new migrations need', () => {
  const database = emptyDatabase();
  migrate(database, [...MIGRATIONS, NOTES]);
  expect(migrate(database)).toEqual([]);
  migrate(database, [...MIGRATIONS, NOTES, REMOVAL]);
  expect(migrate(database, [...MIGRATIONS, NOTES])).toEqual([]);
  expect(() => migrate(database)).toThrow('This version of Nightdokk does not know 003_no_notes.sql, which the database has');
});

it('no older version opens a database whose new migration needs itself', () => {
  const database = emptyDatabase();
  migrate(database, [...MIGRATIONS, { ...NOTES, needs: NOTES.name }]);
  expect(() => migrate(database)).toThrow(
    'does not know 002_notes.sql, which the database has. Install a version that knows it: npm run update',
  );
});
