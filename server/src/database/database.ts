import { existsSync, lstatSync, mkdirSync, readlinkSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { backup, DatabaseSync, type SQLOutputValue, type StatementSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { ExpectedError } from '../core/errors.ts';
import type { SynchronousWork, TransactionPort } from '../core/repositories.ts';
import type { Sql } from './sql.ts';

const BUSY = 5;
const LOCKED = 6;
const CONSTRAINT = 19;
const CONSTRAINT_FOREIGNKEY = 787;
const BUSY_TIMEOUT_MS = 5000;
const LOCK_TIMEOUT_MS = 500;
const ALL_PAGES = 2 ** 31 - 1;

export type Row = Readonly<Record<string, SQLOutputValue>>;

export const isDatabaseError = (error: unknown): error is Error & { readonly errcode: number } =>
  error instanceof Error && 'code' in error && error.code === 'ERR_SQLITE_ERROR';

const hasResult = (error: unknown, result: number): boolean => isDatabaseError(error) && (error.errcode & 0xff) === result;

export const isBusyError = (error: unknown): boolean => hasResult(error, BUSY) || hasResult(error, LOCKED);

export const isConstraintError = (error: unknown): boolean => hasResult(error, CONSTRAINT);

export const isForeignKeyError = (error: unknown): boolean => isDatabaseError(error) && error.errcode === CONSTRAINT_FOREIGNKEY;

const isThenable = (value: unknown): boolean =>
  typeof value === 'object' && value !== null && 'then' in value && typeof value.then === 'function';

function resultOf<T>(work: SynchronousWork<T>): T {
  const result = work();
  if (isThenable(result)) throw new Error('The work of a transaction must not return a promise');
  return result;
}

function openConnection(file: string): DatabaseSync {
  const connection = new DatabaseSync(file, { timeout: BUSY_TIMEOUT_MS });
  try {
    connection.exec('PRAGMA auto_vacuum = INCREMENTAL');
    const mode = connection.prepare('PRAGMA journal_mode = WAL').get()?.journal_mode;
    if (mode !== 'wal') throw new Error(`Expected SQLite WAL mode, got '${String(mode)}'`);
    connection.exec('PRAGMA synchronous = FULL; PRAGMA fullfsync = ON; PRAGMA foreign_keys = ON');
  } catch (error) {
    connection.close();
    throw error;
  }
  return connection;
}

export class Database implements TransactionPort {
  readonly #file: string;
  readonly #connection: DatabaseSync;
  readonly #statements = new Map<string, StatementSync>();
  #isInTransaction = false;

  constructor(file: string) {
    mkdirSync(path.dirname(file), { recursive: true });
    this.#file = file;
    this.#connection = openConnection(file);
  }

  transaction<T>(work: SynchronousWork<T>): T {
    if (this.#isInTransaction) return resultOf(work);
    this.#connection.exec('BEGIN IMMEDIATE');
    this.#isInTransaction = true;
    try {
      const result = resultOf(work);
      this.#connection.exec('COMMIT');
      return result;
    } catch (error) {
      if (this.#connection.isTransaction) this.#connection.exec('ROLLBACK');
      throw error;
    } finally {
      this.#isInTransaction = false;
    }
  }

  all(query: Sql): Row[] {
    return this.#prepared(query).all(...query.values);
  }

  get(query: Sql): Row | undefined {
    return this.#prepared(query).get(...query.values);
  }

  run(query: Sql): number {
    return Number(this.#prepared(query).run(...query.values).changes);
  }

  runScript(script: string): void {
    this.#requireWholeTransaction();
    this.#connection.exec(script);
  }

  compact(): void {
    this.#connection.exec('PRAGMA incremental_vacuum');
    const checkpoint = this.#connection.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();
    if (checkpoint?.busy !== 0) throw new Error('SQLite WAL checkpoint was blocked by another connection');
  }

  async backupTo(file: string): Promise<void> {
    mkdirSync(path.dirname(file), { recursive: true });
    const source = new DatabaseSync(this.#file, { readOnly: true, timeout: BUSY_TIMEOUT_MS });
    try {
      await backup(source, file, { rate: ALL_PAGES });
    } finally {
      source.close();
    }
  }

  close(): void {
    if (this.#connection.isOpen) this.#connection.close();
  }

  #requireWholeTransaction(): void {
    if (this.#isInTransaction && !this.#connection.isTransaction) throw new Error('SQLite ended this transaction after an error');
  }

  #prepared({ text }: Sql): StatementSync {
    this.#requireWholeTransaction();
    const known = this.#statements.get(text);
    if (known !== undefined) return known;
    const statement = this.#connection.prepare(text);
    this.#statements.set(text, statement);
    return statement;
  }
}

export function readOnce(file: string | URL, query: Sql, waitMs = BUSY_TIMEOUT_MS): Row[] {
  const connection = new DatabaseSync(file, { readOnly: true, timeout: waitMs });
  try {
    return connection.prepare(query.text).all(...query.values);
  } finally {
    connection.close();
  }
}

export function checkWritable(file: string, waitMs: number, query: Sql | null): Row[] {
  const location = pathToFileURL(file);
  location.searchParams.set('mode', 'rw');
  const connection = new DatabaseSync(location, { timeout: waitMs });
  try {
    connection.exec('BEGIN IMMEDIATE; CREATE TABLE doctor_write_probe (value); ROLLBACK');
    return query === null ? [] : connection.prepare(query.text).all(...query.values);
  } finally {
    connection.close();
  }
}

export function readWithoutTrace(file: string, query: Sql): Row[] {
  const location = pathToFileURL(file);
  if (!existsSync(`${file}-wal`)) location.searchParams.set('immutable', '1');
  return readOnce(location, query);
}

export function realFile(file: string): string {
  if (existsSync(file)) return realpathSync(file);
  const isLink = lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;
  return isLink ? realFile(path.resolve(realpathSync(path.dirname(file)), readlinkSync(file))) : file;
}

export const lockFile = (database: string): string => `${realFile(database)}.lock`;

const heldLocks = new Set<DatabaseSync>();

export interface DatabaseLock {
  release(): void;
}

export function lockDatabase(database: string): DatabaseLock {
  const file = lockFile(database);
  mkdirSync(path.dirname(file), { recursive: true });
  if (!existsSync(file)) writeFileSync(file, '', { mode: 0o600 });
  const lock = new DatabaseSync(file, { timeout: LOCK_TIMEOUT_MS });
  try {
    lock.exec('BEGIN EXCLUSIVE');
  } catch (error) {
    lock.close();
    if (hasResult(error, BUSY)) throw new ExpectedError(`Another Nightdokk is already using ${database}`, { cause: error });
    throw error;
  }
  heldLocks.add(lock);
  return {
    release: () => {
      heldLocks.delete(lock);
      lock.close();
    },
  };
}

export function isLocked(database: string): boolean {
  const file = lockFile(database);
  if (statSync(file, { throwIfNoEntry: false }) === undefined) return false;
  const lock = new DatabaseSync(file, { readOnly: true, timeout: 0 });
  try {
    lock.exec('BEGIN; SELECT name FROM sqlite_master');
    return false;
  } catch (error) {
    if (hasResult(error, BUSY)) return true;
    throw error;
  } finally {
    lock.close();
  }
}
