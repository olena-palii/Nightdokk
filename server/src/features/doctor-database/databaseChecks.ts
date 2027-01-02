import { getSystemErrorMessage } from 'node:util';
import { millisecondsBetween, type Time, timeOf } from '../../core/time.ts';
import { type FoundBackups, readDailyBackups } from '../../database/backups.ts';
import { type Check, failure, passed, warning } from './checks.ts';
import type { DatabaseState } from './probe.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const DATABASE = 'database';
const BACKUPS = 'backups';

export interface StoredFiles {
  readonly database: string;
  readonly backups: string;
}

export function databaseChecks({ database, backups }: StoredFiles, state: DatabaseState, now: Time): [Check, Check] {
  return [databaseCheck(database, state), backupsCheck(backups, state, now.slice(0, 10))];
}

function databaseCheck(file: string, state: DatabaseState): Check {
  switch (state.kind) {
    case 'current':
      return passed(DATABASE, `${file} is writable and migrated`);
    case 'missing':
      return warning(DATABASE, { message: `${file} does not exist yet`, fix: 'run `npm start`, which creates it' });
    case 'busy':
      return warning(DATABASE, { message: `${file} is busy with another write`, fix: 'try again' });
    case 'foreign':
      return failure(DATABASE, {
        message: `${file} is not a database of this server`,
        fix: 'if it holds the data of the old server, run `npm run move-server`; if not, name another file in NIGHTDOKK_DB_PATH',
      });
    case 'unusable':
      return failure(DATABASE, {
        message: `${file} cannot be read and written: ${state.reason}`,
        fix: "check the file's permissions, or restore it from a backup",
      });
    case 'outdated':
      return failure(DATABASE, {
        message: `migrations not applied: ${state.pending.join(', ')}`,
        fix: 'restart Nightdokk, which applies them',
      });
    case 'newer':
      return failure(DATABASE, {
        message: `migrations unknown to this code: ${state.unknown.join(', ')}`,
        fix: 'update Nightdokk, or restore the copy made before the update',
      });
  }
}

function reasonOf(error: unknown): string {
  if (!(error instanceof Error && 'errno' in error && typeof error.errno === 'number')) throw error;
  return getSystemErrorMessage(error.errno);
}

function backupsCheck(folder: string, state: DatabaseState, today: string): Check {
  if (state.kind !== 'current') return warning(BACKUPS, { message: 'not checked', fix: 'fix the database first' });
  if (state.backupFailure !== null) {
    return failure(BACKUPS, {
      message: `the last backup failed: ${state.backupFailure}`,
      fix: 'check the log; if the database is damaged, restore an earlier copy',
    });
  }
  if (!state.hasBackups) return passed(BACKUPS, 'daily backups are turned off');
  let found: FoundBackups;
  try {
    found = readDailyBackups(folder);
  } catch (error) {
    return failure(BACKUPS, { message: `${folder} cannot be read: ${reasonOf(error)}`, fix: "check the folder's permissions" });
  }
  return freshness(folder, found, { today, isRunning: state.isInUse });
}

const startOf = (day: string): Time => timeOf(new Date(`${day}T00:00:00Z`));

interface Moment {
  readonly today: string;
  readonly isRunning: boolean;
}

function freshness(folder: string, { days, invalid }: FoundBackups, { today, isRunning }: Moment): Check {
  const newest = days
    .filter((day) => day <= today)
    .sort()
    .at(-1);
  const odd = [...invalid, ...days.filter((day) => day > today).map((day) => `daily-${day}.db`)].sort();
  const ignored = odd.length === 0 ? '' : `; not a past date: ${odd.join(', ')}`;
  const age = newest === undefined ? 'no daily backup' : `newest daily backup is from ${newest}`;
  if (newest !== undefined && millisecondsBetween(startOf(newest), startOf(today)) <= DAY_MS) {
    const message = `${age}${ignored}`;
    return odd.length === 0 ? passed(BACKUPS, message) : warning(BACKUPS, { message, fix: `rename or delete them in ${folder}` });
  }
  const message = `${age} in ${folder}${ignored}`;
  if (newest !== undefined && !isRunning) return warning(BACKUPS, { message, fix: 'start Nightdokk, which backs up as it starts' });
  return failure(BACKUPS, { message, fix: 'restart Nightdokk, which backs up as it starts, and check its log' });
}
