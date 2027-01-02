import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { type Database, readWithoutTrace, type Row } from './database.ts';
import { inserted, type Sql, sql } from './sql.ts';
import { timeOf } from '../core/time.ts';

export const MIGRATIONS_FOLDER = path.join(import.meta.dirname, 'migrations');
const FIRST = '001_start.sql';

export interface Migration {
  readonly name: string;
  readonly needs: string;
  readonly script: string;
}

const migration = (name: string, needs: string): Migration => ({
  name,
  needs,
  script: readFileSync(path.join(MIGRATIONS_FOLDER, name), 'utf-8'),
});

export const MIGRATIONS: readonly Migration[] = [migration(FIRST, FIRST)];

export class UnknownDatabaseError extends Error {
  override readonly name = 'UnknownDatabaseError';
  constructor(file: string) {
    super(`${file} is not a database of this server, so it stays as it is. Name another file in NIGHTDOKK_DB_PATH`);
  }
}

export class NewerDatabaseError extends Error {
  override readonly name = 'NewerDatabaseError';
  constructor(names: readonly string[]) {
    super(
      `This version of Nightdokk does not know ${names.join(', ')}, which the database has. ` +
        'Install a version that knows it: npm run update',
    );
  }
}

export function refuseUnknownDatabase(file: string): void {
  if (!existsSync(file)) return;
  const content = readWithoutTrace(file, sql`SELECT name FROM sqlite_master`);
  if (content.length === 0) return;
  const isOurs =
    content.some(({ name }) => name === 'schema_migrations') &&
    readWithoutTrace(file, sql`SELECT name FROM schema_migrations WHERE name = ${FIRST}`).length > 0;
  if (!isOurs) throw new UnknownDatabaseError(file);
}

const MIGRATIONS_TABLE = `
  CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL,
      needs TEXT NOT NULL
  )
`;

type AppliedMigrations = ReadonlyMap<string, string>;

export function readAppliedMigrations(read: (query: Sql) => readonly Row[]): AppliedMigrations {
  if (read(sql`SELECT name FROM sqlite_master WHERE name = 'schema_migrations'`).length === 0) return new Map();
  const rows = read(sql`SELECT name, needs FROM schema_migrations ORDER BY name`);
  return new Map(rows.map(({ name, needs }) => [String(name), String(needs)]));
}

export function compareMigrations(applied: AppliedMigrations, migrations: readonly Migration[] = MIGRATIONS) {
  const known = new Set(migrations.map(({ name }) => name));
  return {
    pending: migrations.filter(({ name }) => !applied.has(name)),
    unreadable: [...applied].filter(([name, needs]) => !known.has(name) && !known.has(needs)).map(([name]) => name),
  };
}

export function migrate(database: Database, migrations: readonly Migration[] = MIGRATIONS): string[] {
  const applied = readAppliedMigrations((query) => database.all(query));
  const { pending, unreadable } = compareMigrations(applied, migrations);
  if (unreadable.length > 0) throw new NewerDatabaseError(unreadable);
  for (const { name, needs, script } of pending) {
    database.transaction(() => {
      database.runScript(MIGRATIONS_TABLE);
      database.runScript(script);
      database.run(sql`INSERT INTO schema_migrations ${inserted({ name, needs, applied_at: timeOf(new Date()) })}`);
    });
  }
  return pending.map(({ name }) => name);
}
