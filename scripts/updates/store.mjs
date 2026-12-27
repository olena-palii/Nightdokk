import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const NOTHING_YET = { project: null, current: null, previous: null, running: null, preparing: null, update: null };
const SQLITE_BUSY = 5;

function realPath(place) {
  if (existsSync(place)) return realpathSync.native(place);
  const parent = path.dirname(place);
  return parent === place ? place : path.join(realPath(parent), path.basename(place));
}

export function versionsFolder(databasePath) {
  return `${realPath(databasePath)}.versions`;
}

export function isUnfinished(update) {
  return ['ready', 'trying'].includes(update?.phase);
}

export function withoutPreparation({ preparing, ...state }, problem) {
  const { id, project, startedAt } = preparing;
  const failed = { id, project, startedAt, phase: 'failed', problem };
  return { ...state, preparing: null, update: isUnfinished(state.update) ? { ...state.update, problem } : failed };
}

export function holdLock(folder, name, waitMs = 0, begin = 'BEGIN EXCLUSIVE') {
  mkdirSync(folder, { recursive: true });
  const lock = new DatabaseSync(path.join(folder, `${name}.lock`));
  try {
    lock.exec(`PRAGMA busy_timeout = ${waitMs}; ${begin}`);
  } catch (error) {
    lock.close();
    if (error.errcode === SQLITE_BUSY) return null;
    throw error;
  }
  return { release: () => lock.close() };
}

export function shareLock(folder, name) {
  return holdLock(folder, name, 0, 'BEGIN; SELECT * FROM sqlite_master');
}

export class UpdateStore {
  #database;

  constructor(folder) {
    mkdirSync(folder, { recursive: true });
    this.#database = new DatabaseSync(path.join(folder, 'state.db'));
    this.#database.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA synchronous = FULL;
      PRAGMA fullfsync = ON;
      CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT NOT NULL);
    `);
  }

  read() {
    const row = this.#database.prepare('SELECT json FROM state').get();
    return row ? JSON.parse(row.json) : NOTHING_YET;
  }

  change(next) {
    this.#database.exec('BEGIN IMMEDIATE');
    try {
      const state = next(this.read());
      if (state) this.#database.prepare('INSERT OR REPLACE INTO state (id, json) VALUES (1, ?)').run(JSON.stringify(state));
      this.#database.exec('COMMIT');
      return state;
    } catch (error) {
      this.#rollBack();
      throw error;
    }
  }

  #rollBack() {
    try {
      this.#database.exec('ROLLBACK');
    } catch {}
  }

  close() {
    this.#database.close();
  }
}
