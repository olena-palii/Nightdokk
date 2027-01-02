import { existsSync } from 'node:fs';
import { checkWritable, isBusyError, isDatabaseError, isLocked, readOnce } from '../../database/database.ts';
import { compareMigrations, readAppliedMigrations, refuseUnknownDatabase, UnknownDatabaseError } from '../../database/migrations.ts';
import { BACKUP_STATE, backupStateIn } from '../../database/retention.ts';
import type { Sql } from '../../database/sql.ts';

const BUSY_MS = 5000;

export type DatabaseState =
  | { readonly kind: 'missing' }
  | { readonly kind: 'busy' }
  | { readonly kind: 'foreign' }
  | { readonly kind: 'unusable'; readonly reason: string }
  | { readonly kind: 'outdated'; readonly pending: readonly string[] }
  | { readonly kind: 'newer'; readonly unknown: readonly string[] }
  | { readonly kind: 'current'; readonly hasBackups: boolean; readonly isInUse: boolean; readonly backupFailure: string | null };

function inspectExisting(file: string, waitMs: number): DatabaseState {
  refuseUnknownDatabase(file);
  const read = (query: Sql) => readOnce(file, query, waitMs);
  const { pending, unreadable } = compareMigrations(readAppliedMigrations(read));
  const isCurrent = unreadable.length === 0 && pending.length === 0;
  const backups = isCurrent ? backupStateIn(read(BACKUP_STATE)[0]) : { enabled: false, failure: null };
  checkWritable(file, waitMs);
  if (unreadable.length > 0) return { kind: 'newer', unknown: unreadable };
  if (pending.length > 0) return { kind: 'outdated', pending: pending.map(({ name }) => name) };
  return { kind: 'current', hasBackups: backups.enabled, isInUse: isLocked(file), backupFailure: backups.failure };
}

export function inspectDatabase(file: string, waitMs = BUSY_MS): DatabaseState {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the path comes from our own settings
  if (!existsSync(file)) return { kind: 'missing' };
  try {
    return inspectExisting(file, waitMs);
  } catch (error) {
    if (error instanceof UnknownDatabaseError) return { kind: 'foreign' };
    if (!isDatabaseError(error)) throw error;
    return isBusyError(error) ? { kind: 'busy' } : { kind: 'unusable', reason: error.message };
  }
}
