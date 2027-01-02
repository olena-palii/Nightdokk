import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { commitOf, readGit } from '../supervisor.mjs';
import { isOpen, stateFile, UpdateStore, versionsFolder } from './store.mjs';

const PYTHON = 'python';
const NODE = 'node';
const SERVERS = {
  [PYTHON]: { sign: 'backend/src/nightdokk/adapters/sqlite/known_database.py', migrations: 'backend/src/nightdokk' },
  [NODE]: { sign: 'server/src/start/main.ts', migrations: 'server/src/database/migrations' },
};
const FIRST_OF_NODE = '001_start.sql';
const OTHER_SERVER = {
  [NODE]: [
    'The newest version has a new server, which begins with empty data. So this update cannot install it. To move to it:',
    '1. Wait until all runs and sessions are finished, or cancel them.',
    '2. Stop Nightdokk: press Ctrl+C in its terminal.',
    '3. Run this command in the project folder: git pull && npm run move-server',
    'Your old data stays where it is',
  ].join('\n'),
  [PYTHON]: [
    'That version has the old server, which cannot open your data and has nothing of what happened since you moved to the new one.',
    'So this update cannot install it. The way back is in docs/development.md on GitHub, under "Changing to the new server"',
  ].join('\n'),
};

export function serverOf(folder) {
  return Object.keys(SERVERS).find((server) => existsSync(path.join(folder, SERVERS[server].sign))) ?? null;
}

export const hasNodeServer = (folder) => serverOf(folder) === NODE;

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

function appliedMigrations(databasePath) {
  if (!existsSync(databasePath)) return [];
  const database = new DatabaseSync(databasePath, { readOnly: true });
  try {
    if (!database.prepare("SELECT 1 FROM sqlite_master WHERE name = 'schema_migrations'").get()) return [];
    return database.prepare('SELECT * FROM schema_migrations').all();
  } finally {
    database.close();
  }
}

function serverOfData(databasePath) {
  const applied = appliedMigrations(databasePath);
  if (applied.length === 0) return null;
  return applied.some(({ name }) => name === FIRST_OF_NODE) ? NODE : PYTHON;
}

export const hasPythonData = (databasePath) => serverOfData(databasePath) === PYTHON;
export const hasNodeData = (databasePath) => serverOfData(databasePath) === NODE;

export function isEmptyDatabase(databasePath) {
  const database = new DatabaseSync(databasePath, { readOnly: true });
  try {
    return !database.prepare('SELECT 1 FROM sqlite_master').get();
  } finally {
    database.close();
  }
}

function serverBefore(databasePath, running) {
  return serverOfData(databasePath) ?? serverOf(running);
}

export function otherServer(databasePath, folder, running = folder) {
  const before = serverBefore(databasePath, running);
  const server = serverOf(folder) ?? PYTHON;
  return before === null || server === before ? null : OTHER_SERVER[server];
}

export function unknownMigrations(databasePath, folder) {
  const applied = appliedMigrations(databasePath);
  if (applied.length === 0) return [];
  const files = readdirSync(path.join(folder, SERVERS[serverOf(folder) ?? PYTHON].migrations), { recursive: true });
  const known = new Set(files.filter((file) => file.endsWith('.sql')).map((file) => path.basename(file)));
  return applied.filter(({ name, needs }) => !known.has(name) && !known.has(needs)).map(({ name }) => name);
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
