import { accessSync, constants, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { InvalidValueError } from '../core/errors.ts';
import { readJson } from '../core/model.ts';
import type { FileIds } from '../core/updates.ts';
import { realFile } from '../database/database.ts';

const OWN_BACKUPS = 'server';
const MIN_SESSION_MEMORY_MB = 512;
const DEFAULT_LIMITS = { cpus: 2, memoryMb: 4096 };
const StartScripts = z.record(z.string(), z.string().nullable());

export type Environment = Readonly<Record<string, string | undefined>>;

export interface SessionLimits {
  readonly cpus: number;
  readonly memoryMb: number;
}

export function required(env: Environment, name: string): string {
  const value = env[name];
  if (value === undefined || value === '') throw new InvalidValueError(`${name} environment variable must be set`);
  return value;
}

export function databaseFiles(env: Environment): { database: string; backups: string } {
  const database = realFile(path.resolve(required(env, 'NIGHTDOKK_DB_PATH')));
  const { NIGHTDOKK_BACKUP_DIR: backups } = env;
  const folder =
    backups === undefined || backups === '' ? path.join(path.dirname(database), 'backups') : path.resolve(backups, OWN_BACKUPS);
  return { database, backups: folder };
}

export function projectFolder({ NIGHTDOKK_PROJECT_DIR: folder }: Environment, code: string): string {
  if (folder === undefined || folder === '') return code;
  /* eslint-disable security/detect-non-literal-fs-filename -- the path comes from our own settings */
  if (!path.isAbsolute(folder) || !statSync(folder, { throwIfNoEntry: false })?.isDirectory()) {
    throw new InvalidValueError(`NIGHTDOKK_PROJECT_DIR must be an existing absolute folder: ${folder}`);
  }
  return realpathSync(folder);
  /* eslint-enable security/detect-non-literal-fs-filename */
}

function isProgram(file: string): boolean {
  try {
    accessSync(file, constants.X_OK);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- the folders come from our own PATH
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

export function requireGit({ PATH: folders = '' }: Environment): void {
  if (!folders.split(path.delimiter).some((folder) => isProgram(path.join(folder, 'git')))) {
    throw new InvalidValueError('git binary not found on PATH');
  }
}

export const startScripts = ({ NIGHTDOKK_START_SCRIPTS: scripts }: Environment): FileIds | null =>
  scripts === undefined ? null : readJson(StartScripts, scripts);

export const logsRequests = ({ NIGHTDOKK_REQUEST_LOG: log }: Environment): boolean => log !== 'off';

function wholeNumber(env: Environment, name: string): number | undefined {
  const raw = env[name];
  if (raw === undefined) return undefined;
  if (!/^\d+$/.test(raw)) throw new InvalidValueError(`${name} must be a whole number, got '${raw}'`);
  return Number(raw);
}

export function sessionLimits(env: Environment): SessionLimits {
  const cpus = wholeNumber(env, 'NIGHTDOKK_SESSION_CPUS') ?? DEFAULT_LIMITS.cpus;
  const memoryMb = wholeNumber(env, 'NIGHTDOKK_SESSION_MEMORY_MB') ?? DEFAULT_LIMITS.memoryMb;
  if (cpus < 1) throw new InvalidValueError(`A session needs at least 1 CPU, got ${String(cpus)}`);
  if (memoryMb < MIN_SESSION_MEMORY_MB) {
    throw new InvalidValueError(`A session needs at least ${String(MIN_SESSION_MEMORY_MB)} MB of memory, got ${String(memoryMb)}`);
  }
  return { cpus, memoryMb };
}
