import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { UpdateStore, versionsFolder } from './store.mjs';

export function isInstalled(versions, folder) {
  return path.dirname(folder) === versions;
}

export function chosenVersion(databasePath, project) {
  const versions = versionsFolder(databasePath);
  if (!existsSync(path.join(versions, 'state.db'))) return null;
  const store = new UpdateStore(versions);
  const state = store.read();
  store.close();
  if (state.project !== project || !state.current) return null;
  const { folder } = state.current;
  const onlyTheCheckoutFits = existsSync(folder) && !knowsAll(databasePath, folder) && knowsAll(databasePath, project);
  return onlyTheCheckoutFits ? null : state.current;
}

function knowsAll(databasePath, folder) {
  try {
    return unknownMigrations(databasePath, folder).length === 0;
  } catch {
    return false;
  }
}

export function unknownMigrations(databasePath, folder) {
  if (!existsSync(databasePath)) return [];
  const database = new DatabaseSync(databasePath, { readOnly: true });
  try {
    if (!database.prepare("SELECT 1 FROM sqlite_master WHERE name = 'schema_migrations'").get()) return [];
    const files = readdirSync(path.join(folder, 'backend/src/nightdokk'), { recursive: true });
    const known = new Set(files.filter((file) => file.endsWith('.sql')).map((file) => path.basename(file)));
    const applied = database.prepare('SELECT name FROM schema_migrations').all();
    return applied.map(({ name }) => name).filter((name) => !known.has(name));
  } finally {
    database.close();
  }
}

export function runVersion(folder, args, env) {
  const child = spawn(process.execPath, ['scripts/run.mjs', ...args], { cwd: folder, env, stdio: 'inherit' });
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT']) process.on(signal, () => child.kill(signal));
  return new Promise((resolve) => {
    child.once('error', (error) => {
      console.error(`Version ${folder} cannot be started: ${error.message}`);
      resolve(1);
    });
    child.once('exit', (code) => resolve(code ?? 1));
  });
}
