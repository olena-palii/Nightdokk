import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { onTestFinished } from 'vitest';
import { change } from '../core/model.ts';
import { sha256Of } from '../core/project.ts';
import { Session } from '../core/session.ts';
import { later } from '../core/time.ts';
import { Database, realFile } from '../database/database.ts';
import { migrate } from '../database/migrations.ts';
import { SqliteSessionRepository } from '../database/sessions.ts';
import { inserted, sql } from '../database/sql.ts';
import { aSession, ID, idOf, NOW } from './samples.ts';

export function temporaryFolder(): string {
  const folder = realFile(mkdtempSync(path.join(tmpdir(), 'nightdokk-')));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

export function emptyDatabase(file = path.join(temporaryFolder(), 'test.db')): Database {
  const database = new Database(file);
  onTestFinished(() => database.close());
  database.runScript('PRAGMA synchronous = OFF');
  migrate(database);
  return database;
}

function addOwners(database: Database): void {
  const project = { id: ID, name: 'demo', repo_path: '/projects/demo', created_at: NOW };
  const snapshot = { id: ID, kind: 'session', sha256: sha256Of('{}'), payload_json: '{}', created_at: NOW };
  const node = { id: ID, name: 'local', transport: 'local', capabilities_json: '["cpu"]', status: 'online', created_at: NOW };
  database.run(sql`INSERT INTO projects ${inserted(project)}`);
  database.run(sql`INSERT INTO config_snapshots ${inserted(snapshot)}`);
  database.run(sql`INSERT INTO nodes ${inserted(node)}`);
}

export function storedSession(tags: readonly string[] = ['before', 'before']): { database: Database; session: Session } {
  const database = emptyDatabase();
  addOwners(database);
  const session = aSession();
  new SqliteSessionRepository(database).createSession(session, tags);
  return { database, session };
}

export function anotherSession(number: number, fields: Partial<Session> = {}): Session {
  const created = later(NOW, number * 1000);
  const own = { id: idOf(number), branch_name: `nightdokk/${idOf(number)}`, created_at: created, updated_at: created };
  return change(Session, aSession(), { ...own, ...fields });
}
