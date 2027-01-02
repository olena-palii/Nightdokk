import path from 'node:path';
import { z } from 'zod';
import { InvalidValueError } from '../core/errors.ts';
import type { Log } from '../core/log.ts';
import { readJson } from '../core/model.ts';
import type { PageVersion, PageVersionReader } from '../core/updates.ts';
import { isDatabaseError, readOnce } from './database.ts';
import { sql } from './sql.ts';

const BUSY_MS = 1000;

const State = z.object({
  running: z.string().nullable().default(null),
  page: z.object({ commit: z.string(), folder: z.string() }).nullable().default(null),
});

type Environment = Readonly<Record<string, string | undefined>>;

const isSamePath = (one: string, other: string): boolean => path.resolve(one) === path.resolve(other);

export function installedVersion({ NIGHTDOKK_UPDATE_STATE: file }: Environment, code: string): string | null {
  return file !== undefined && isSamePath(path.dirname(file), path.dirname(code)) ? code : null;
}

export class UpdateState {
  readonly #file: string;
  readonly #code: string;
  readonly #log: Log;
  #last: PageVersion | null = null;

  constructor(file: string, code: string, log: Log) {
    this.#file = file;
    this.#code = code;
    this.#log = log;
  }

  pageVersion(): PageVersion | null {
    try {
      this.#last = this.#read();
    } catch (error) {
      if (!isDatabaseError(error) && !(error instanceof InvalidValueError)) throw error;
      this.#log.warning(`The version of the page cannot be read: ${error.message}`);
    }
    return this.#last;
  }

  #read(): PageVersion | null {
    const [row] = readOnce(this.#file, sql`SELECT json FROM state`, BUSY_MS);
    if (row === undefined) return null;
    const { running, page } = readJson(State, String(row.json));
    return page !== null && running !== null && isSamePath(running, this.#code) ? page : null;
  }
}

export function pageVersionReader(
  { NIGHTDOKK_UPDATE_STATE: file }: Environment,
  { code, project }: { readonly code: string; readonly project: string },
  log: Log,
): PageVersionReader | null {
  if (file === undefined || isSamePath(code, project)) return null;
  const state = new UpdateState(file, code, log);
  return () => state.pageVersion();
}
