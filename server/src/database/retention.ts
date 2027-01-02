import { BackupFailedError } from '../core/errors.ts';
import type { Log } from '../core/log.ts';
import type { BackupPort, RetentionRepositoryPort } from '../core/repositories.ts';
import type { Session } from '../core/session.ts';
import type { Time } from '../core/time.ts';
import { Database, isDatabaseError, type Row } from './database.ts';
import { rowToSession, SESSION_COLUMNS } from './sessions.ts';
import { assigned, sql } from './sql.ts';

export const BACKUP_STATE = sql`SELECT auto_backup, backup_failure FROM settings WHERE id = 1`;

export function backupStateIn(row: Row | undefined): { enabled: boolean; failure: string | null } {
  if (row === undefined) throw new Error('The database has lost its settings');
  return { enabled: row.auto_backup === 1, failure: row.backup_failure === null ? null : String(row.backup_failure) };
}

function checkedCopy(file: string): string {
  const copy = new Database(file);
  try {
    copy.run(sql`UPDATE settings SET backup_failure = NULL`);
    return String(copy.get(sql`PRAGMA quick_check(1)`)?.quick_check);
  } finally {
    copy.close();
  }
}

export class SqliteRetentionRepository implements RetentionRepositoryPort, BackupPort {
  readonly #database: Database;
  readonly #log: Log;
  #unsaved: { readonly failure: string | null } | null = null;

  constructor(database: Database, log: Log) {
    this.#database = database;
    this.#log = log;
  }

  pruneEventsBefore(cutoff: Time): void {
    this.#database.run(sql`DELETE FROM events WHERE created_at < ${cutoff}`);
  }

  expiredSessions(cutoff: Time): Session[] {
    return this.#database.all(sql`SELECT ${SESSION_COLUMNS} FROM sessions WHERE sessions.archived_at < ${cutoff}`).map(rowToSession);
  }

  isLastInExpiredWorkspace(sessionId: string, cutoff: Time): boolean {
    const later = this.#database.get(sql`
      SELECT 1 FROM sessions AS s
      JOIN sessions AS one ON one.branch_name = s.branch_name
      WHERE s.id = ${sessionId}
        AND ((one.created_at, one.id) > (s.created_at, s.id) OR one.archived_at IS NULL OR one.archived_at >= ${cutoff})
      LIMIT 1
    `);
    return later === undefined;
  }

  compact(): void {
    this.#database.compact();
  }

  async backupTo(file: string): Promise<void> {
    let found: string;
    try {
      await this.#database.backupTo(file);
      found = checkedCopy(file);
    } catch (error) {
      if (!isDatabaseError(error)) throw error;
      throw new BackupFailedError(`The database could not be copied: ${error.message}`, { cause: error });
    }
    if (found !== 'ok') throw new BackupFailedError(`The copy did not pass SQLite's quick_check: ${found}`);
  }

  autoBackup(): boolean {
    return this.backupState().enabled;
  }

  setAutoBackup(enabled: boolean): void {
    this.#database.run(sql`UPDATE settings SET ${assigned({ auto_backup: enabled, backup_failure: null })} WHERE id = 1`);
    this.#unsaved = null;
  }

  backupState(): { enabled: boolean; failure: string | null } {
    const saved = backupStateIn(this.#database.get(BACKUP_STATE));
    return this.#unsaved === null ? saved : { ...saved, failure: this.#unsaved.failure };
  }

  setBackupFailure(failure: string | null): void {
    try {
      this.#database.run(sql`UPDATE settings SET backup_failure = ${failure} WHERE id = 1`);
      this.#unsaved = null;
    } catch (error) {
      if (!isDatabaseError(error)) throw error;
      this.#unsaved = { failure };
      this.#log.error('The result of the backup could not be saved', error);
    }
  }
}
