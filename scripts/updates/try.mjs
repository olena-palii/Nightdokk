import { existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { backendEnv } from '../backend-env.mjs';

const LIMIT_MS = 30_000;
const BUSY_MS = 5_000;
export const TRY_FOLDER = 'try';

function copyDatabase(from, to) {
  const database = new DatabaseSync(from, { readOnly: true });
  try {
    database.exec(`PRAGMA busy_timeout = ${BUSY_MS}`);
    database.prepare('VACUUM INTO ?').run(to);
  } catch (error) {
    throw new Error(`The database could not be copied to try the new version: ${error.message}`, { cause: error });
  } finally {
    database.close();
  }
}

export async function tryOnACopy({ versions, databasePath, project, folder, env, run, limitMs = LIMIT_MS }) {
  const place = path.join(versions, TRY_FOLDER);
  const remove = () => rmSync(place, { recursive: true, force: true, maxRetries: 3 });
  const temporary = path.join(place, 'tmp');
  const copy = path.join(place, 'nightdokk.db');
  const own = {
    ...env,
    NIGHTDOKK_PROJECT_DIR: project,
    NIGHTDOKK_DB_PATH: copy,
    NIGHTDOKK_BACKUP_DIR: path.join(place, 'backups'),
    TMPDIR: temporary,
  };
  remove();
  try {
    mkdirSync(temporary, { recursive: true, mode: 0o700 });
    if (existsSync(databasePath)) copyDatabase(databasePath, copy);
    const backend = path.join(folder, 'backend');
    const options = { cwd: backend, env: backendEnv(own, folder), stdin: 'pipe', limitMs };
    await run(path.join(backend, '.venv/bin/python'), ['-m', 'nightdokk', 'update-try'], options).catch((error) => {
      throw new Error(`The new version does not work on a copy of the database: ${error.message}`, { cause: error });
    });
  } finally {
    remove();
  }
}
