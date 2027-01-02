import { mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { BackupFailedError } from '../core/errors.ts';
import { Lock } from '../core/lock.ts';
import type { BackupPort, RetentionRepositoryPort } from '../core/repositories.ts';
import type { Time } from '../core/time.ts';

const DAILY = /^daily-\d{4}-\d{2}-\d{2}\.db$/;
const WEEKLY = /^weekly-\d{4}-W\d{2}\.db$/;
const DAILY_KEPT = 7;
const WEEKLY_KEPT = 4;
const DAY = 24 * 60 * 60 * 1000;

export interface FoundBackups {
  readonly days: readonly string[];
  readonly invalid: readonly string[];
}

function isDay(day: string): boolean {
  const date = new Date(`${day}T00:00:00Z`);
  return !day.startsWith('0000') && !Number.isNaN(date.getTime()) && date.toISOString().startsWith(day);
}

export function readDailyBackups(folder: string): FoundBackups {
  if (statSync(folder, { throwIfNoEntry: false }) === undefined) return { days: [], invalid: [] };
  const names = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && DAILY.test(entry.name))
    .map(({ name }) => name);
  const dayOf = (name: string): string => name.slice('daily-'.length, -'.db'.length);
  return {
    days: names.map(dayOf).filter(isDay),
    invalid: names.filter((name) => !isDay(dayOf(name))),
  };
}

const isFileError = (error: unknown): error is Error => error instanceof Error && 'syscall' in error;

const twoDigits = (number: number): string => String(number).padStart(2, '0');

function isoWeek(now: Time): string {
  const date = new Date(now);
  const thursday = new Date(date.getTime() + (4 - (date.getUTCDay() || 7)) * DAY);
  const year = thursday.getUTCFullYear();
  const start = new Date(0).setUTCFullYear(year, 0, 1);
  const week = Math.floor((thursday.getTime() - start) / (7 * DAY)) + 1;
  return `${String(year).padStart(4, '0')}-W${twoDigits(week)}`;
}

interface Rotation {
  readonly name: string;
  readonly pattern: RegExp;
  readonly keep: number;
  readonly refresh: boolean;
}

export class DailyBackups {
  readonly #repository: RetentionRepositoryPort & BackupPort;
  readonly #folder: string;
  readonly #now: () => Time;
  readonly #turn = new Lock('other');

  constructor(repository: RetentionRepositoryPort & BackupPort, folder: string, now: () => Time) {
    this.#repository = repository;
    this.#folder = folder;
    this.#now = now;
  }

  compact(): Promise<void> {
    return this.#turn.hold(() => this.#repository.compact());
  }

  backUpIfOn(now: Time): Promise<void> {
    return this.#turn.hold(async () => {
      if (this.#repository.autoBackup()) await this.#backUp(now, { refreshDaily: false });
    });
  }

  backupState(): { enabled: boolean; failure: string | null } {
    return this.#repository.backupState();
  }

  setAutoBackup(enabled: boolean): Promise<void> {
    return this.#turn.hold(async () => {
      if (enabled) await this.#backUp(this.#now(), { refreshDaily: !this.#repository.autoBackup() });
      this.#repository.setAutoBackup(enabled);
    });
  }

  async #backUp(now: Time, { refreshDaily }: { refreshDaily: boolean }): Promise<void> {
    try {
      await this.#rotate({ name: `daily-${now.slice(0, 10)}.db`, pattern: DAILY, keep: DAILY_KEPT, refresh: refreshDaily });
      await this.#rotate({ name: `weekly-${isoWeek(now)}.db`, pattern: WEEKLY, keep: WEEKLY_KEPT, refresh: false });
    } catch (error) {
      const failed = isFileError(error)
        ? new BackupFailedError(`The backup folder could not be written: ${error.message}`, { cause: error })
        : error;
      if (failed instanceof BackupFailedError) this.#repository.setBackupFailure(failed.message);
      throw failed;
    }
    this.#repository.setBackupFailure(null);
  }

  async #rotate({ name, pattern, keep, refresh }: Rotation): Promise<void> {
    mkdirSync(this.#folder, { recursive: true });
    const destination = path.join(this.#folder, name);
    if (refresh || statSync(destination, { throwIfNoEntry: false }) === undefined) await this.#copyTo(destination);
    const copies = readdirSync(this.#folder, { withFileTypes: true }).filter((entry) => entry.isFile() && pattern.test(entry.name));
    const newestFirst = copies
      .map((entry) => entry.name)
      .sort()
      .reverse();
    for (const expired of newestFirst.slice(keep)) rmSync(path.join(this.#folder, expired), { force: true });
  }

  async #copyTo(destination: string): Promise<void> {
    const pending = mkdtempSync(path.join(this.#folder, 'tmp'));
    try {
      const copy = path.join(pending, path.basename(destination));
      await this.#repository.backupTo(copy);
      renameSync(copy, destination);
    } finally {
      rmSync(pending, { recursive: true, force: true });
    }
  }
}
