import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { commitOf, readGit } from '../supervisor.mjs';
import { isOpen, stateFile, UpdateStore, versionsFolder } from './store.mjs';

export function isInstalled(versions, folder) {
  return path.dirname(folder) === versions;
}

export function isLost(version) {
  return Boolean(version) && !existsSync(version.folder);
}

export function chosenVersion(databasePath, project) {
  const versions = versionsFolder(databasePath);
  if (!existsSync(stateFile(versions))) return null;
  const store = new UpdateStore(versions);
  const state = store.read();
  store.close();
  if (state.project !== project) return null;
  return isLost(state.current) && isOpen(state.update) ? null : state.current;
}

export function newerCheckoutHint(project, folder) {
  if (readGit(project, 'symbolic-ref', '--short', 'HEAD') !== 'main') return null;
  if (readGit(project, 'status', '--porcelain', '--untracked-files=no') !== '') return null;
  if (readGit(project, 'merge-base', '--is-ancestor', 'HEAD', 'refs/remotes/origin/main') === null) return null;
  const running = commitOf(folder);
  const [older, newer] = (running && readGit(project, 'rev-list', '--left-right', '--count', `${running}...HEAD`))?.split('\t') ?? [];
  if (older !== '0' || newer === '0') return null;
  const commits = newer === '1' ? '1 commit' : `${newer} commits`;
  return `This is the installed version ${running.slice(0, 7)}. Your checkout in ${project} is ${commits} newer. To use the newest version: npm run update`;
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
