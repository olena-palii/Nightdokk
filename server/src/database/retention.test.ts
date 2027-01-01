import path from 'node:path';
import { expect, it } from 'vitest';
import { BackupFailedError } from '../core/errors.ts';
import type { Session } from '../core/session.ts';
import { later } from '../core/time.ts';
import { ID, NOW } from '../test/samples.ts';
import { aStep, storedRuns } from '../test/storedRuns.ts';
import { anotherSession, emptyDatabase, storedSession, temporaryFolder } from '../test/storedSession.ts';
import { Database, isDatabaseError } from './database.ts';
import { SqliteRetentionRepository } from './retention.ts';
import { SqliteSessionRepository } from './sessions.ts';
import { sql } from './sql.ts';

function withLog(database: Database) {
  const logged: unknown[] = [];
  const log = { info: () => undefined, warning: () => undefined, error: (message: string) => logged.push(message) };
  return { database, logged, retention: new SqliteRetentionRepository(database, log) };
}

const archived = (number: number, milliseconds: number, fields: Partial<Session> = {}) =>
  anotherSession(number, { state: 'completed', archived_at: later(NOW, milliseconds), ...fields });

it('sessions expire when they were archived before the cutoff', () => {
  const { database, retention } = withLog(storedSession().database);
  const sessions = new SqliteSessionRepository(database);
  const [old, atCutoff, recent] = [archived(2, -1), archived(3, 0), archived(4, 1)];
  for (const session of [old, atCutoff, recent]) sessions.createSession(session);
  expect(retention.expiredSessions(NOW)).toEqual([old]);
});

it('a workspace goes with the newest session of its branch, when all of them have expired', () => {
  const isLast = (...sessions: readonly Session[]) => {
    const all = storedRuns(7, 8);
    const { retention } = withLog(all.database);
    for (const session of sessions) all.sessions.createSession(session);
    return sessions.map(({ id }) => retention.isLastInExpiredWorkspace(id, NOW));
  };
  const step = (number: number, milliseconds: number, fields: Partial<Session> = {}) =>
    aStep(number, 7, { state: 'completed', archived_at: later(NOW, milliseconds), ...fields });
  const [first, second] = [step(2, -5), step(3, -9)];
  expect(isLast(first)).toEqual([true]);
  expect(isLast(first, second)).toEqual([false, true]);
  expect(isLast(step(2, -9), step(3, -5, { created_at: first.created_at }))).toEqual([false, true]);
  expect(isLast(step(2, 0), second)).toEqual([false, false]);
  expect(isLast(aStep(2, 7), second)).toEqual([false, false]);
  expect(isLast(first, aStep(3, 8))).toEqual([true, false]);
});

it('a copy is checked and does not carry the failure of an earlier one', async () => {
  const { database, retention } = withLog(storedSession().database);
  retention.setBackupFailure('no space');
  const file = path.join(temporaryFolder(), 'copy.db');
  await retention.backupTo(file);
  const copy = new Database(file);
  expect(copy.get(sql`SELECT backup_failure FROM settings`)).toEqual({ backup_failure: null });
  expect(new SqliteSessionRepository(copy).getSession(ID)).toEqual(new SqliteSessionRepository(database).getSession(ID));
  copy.close();
  expect(retention.backupState()).toEqual({ enabled: true, failure: 'no space' });
});

it('a copy that SQLite cannot make or that is damaged is a failed backup', async () => {
  const { database, retention } = withLog(emptyDatabase());
  const folder = temporaryFolder();
  const failure = await retention.backupTo(folder).catch((error: unknown) => error);
  expect(failure).toBeInstanceOf(BackupFailedError);
  expect(String(failure)).toBe('BackupFailedError: The database could not be copied: unable to open database file');
  database.runScript(`
    CREATE TABLE damaged (value INTEGER CHECK (value > 0));
    PRAGMA ignore_check_constraints = ON;
    INSERT INTO damaged VALUES (-1);
  `);
  await expect(retention.backupTo(path.join(folder, 'copy.db'))).rejects.toThrow(
    new BackupFailedError("The copy did not pass SQLite's quick_check: CHECK constraint failed in damaged"),
  );
});

it('the setting is stored, and changing it ends a shown failure', () => {
  const { database, retention } = withLog(emptyDatabase());
  expect(retention.autoBackup()).toBe(true);
  for (const enabled of [false, true]) {
    retention.setBackupFailure('no space');
    expect(retention.backupState().failure).toBe('no space');
    retention.setAutoBackup(enabled);
    expect(withLog(database).retention.backupState()).toEqual({ enabled, failure: null });
    expect(retention.autoBackup()).toBe(enabled);
  }
});

it('a failure that cannot be saved is still shown until something newer is saved', () => {
  const { database, logged, retention } = withLog(emptyDatabase());
  const whenFull = (work: () => void) => {
    database.runScript('PRAGMA query_only = ON');
    work();
    database.runScript('PRAGMA query_only = OFF');
  };
  whenFull(() => retention.setBackupFailure('no space'));
  expect(logged).toEqual(['The result of the backup could not be saved']);
  expect(retention.backupState()).toEqual({ enabled: true, failure: 'no space' });
  whenFull(() => expect(() => retention.setAutoBackup(false)).toThrow(expect.toSatisfy(isDatabaseError)));
  expect(retention.backupState()).toEqual({ enabled: true, failure: 'no space' });
  retention.setAutoBackup(false);
  expect(retention.backupState()).toEqual({ enabled: false, failure: null });

  retention.setBackupFailure('saved');
  whenFull(() => retention.setBackupFailure(null));
  expect(retention.backupState().failure).toBeNull();
  retention.setBackupFailure('newer');
  expect(retention.backupState().failure).toBe('newer');
});
