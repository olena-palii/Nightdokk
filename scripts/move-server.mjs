import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { backendEnv } from './backend-env.mjs';
import { chosenVersion, hasNodeServer, hasPythonData, runVersion } from './updates/choice.mjs';
import { holdLock, versionsFolder } from './updates/store.mjs';

const URL_NAMESPACE = Buffer.from('6ba7b8119dad11d180b400c04fd430c8', 'hex');
const COPY = 'before-the-new-server.db';
const SHOWN = 10;
const SAME_FILE =
  'NIGHTDOKK_DB_PATH names one file, and the new server needs another. ' +
  'Set it to a new file, and name the old one: npm run move-server -- --from <old file>';
const UNFINISHED_SESSIONS = `
  SELECT title FROM sessions
  WHERE archived_at IS NULL AND orchestrator_run_id IS NULL AND state NOT IN ('completed', 'failed', 'cancelled')
  ORDER BY created_at
`;
const UNFINISHED_RUNS = `
  SELECT name AS title FROM orchestrator_runs WHERE state NOT IN ('completed', 'failed', 'cancelled') ORDER BY created_at
`;

class MoveRefused extends Error {}

const markerOf = (newPath) => path.join(path.dirname(newPath), 'moved.json');

export const isMoveOpen = ({ oldPath, newPath }) => !existsSync(markerOf(newPath)) && hasPythonData(oldPath);

export function placesOf(env, code, from = null) {
  const { NIGHTDOKK_PROJECT_DIR: project, NIGHTDOKK_DB_PATH: inUse, NIGHTDOKK_BACKUP_DIR: backups } = backendEnv(env, code);
  const oldPath = from ? path.resolve(from) : inUse;
  return {
    code,
    project,
    oldPath,
    newPath: env.NIGHTDOKK_DB_PATH ? inUse : path.join(project, 'data/server/nightdokk.db'),
    backups: backups ?? path.join(path.dirname(oldPath), 'backups'),
    back: `npm run move-server -- --old${from ? ` --from ${from}` : ''}`,
  };
}

export function instanceOf(databasePath) {
  const real = existsSync(databasePath) ? realpathSync.native(databasePath) : databasePath;
  const encoded = [...Buffer.from(real)].map((byte) => {
    const letter = String.fromCharCode(byte);
    return /[\w.~/-]/.test(letter) ? letter : `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
  });
  const hash = createHash('sha1')
    .update(URL_NAMESPACE)
    .update(`file://${encoded.join('')}`)
    .digest()
    .subarray(0, 16);
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  return hash.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
}

function requireNode(code, version) {
  const { engines } = JSON.parse(readFileSync(path.join(code, 'server/package.json'), 'utf8'));
  const needed = engines.node.replace(/^>=/, '');
  const [[major, minor], [neededMajor, neededMinor]] = [version, needed].map((text) => text.split('.').map(Number));
  if (major > neededMajor || (major === neededMajor && minor >= neededMinor)) return;
  throw new MoveRefused(`The new server needs Node ${needed} or newer, and this is ${version}. Install it from https://nodejs.org`);
}

function unfinishedWork(databasePath) {
  const database = new DatabaseSync(databasePath, { readOnly: true });
  try {
    return [UNFINISHED_RUNS, UNFINISHED_SESSIONS].flatMap((query) => database.prepare(query).all()).map(({ title }) => title);
  } finally {
    database.close();
  }
}

function requireNoWork(databasePath) {
  const titles = unfinishedWork(databasePath);
  if (titles.length === 0) return;
  const more = titles.length > SHOWN ? [`and ${titles.length - SHOWN} more`] : [];
  const list = [...titles.slice(0, SHOWN), ...more].map((title) => `- ${title}`).join('\n');
  throw new MoveRefused(
    `These runs and sessions are not finished, and the new server would not know them:\n${list}\nFinish or cancel them first`,
  );
}

function requireNoAgent(databasePath, podman) {
  const label = `label=nightdokk.instance_id=${instanceOf(databasePath)}`;
  const { status, stdout } = podman(['ps', '--quiet', '--filter', label]);
  if (status !== 0) {
    throw new MoveRefused('Podman does not answer, so nobody knows whether an agent still works. Start it first: podman machine start');
  }
  const count = stdout.split('\n').filter(Boolean).length;
  if (count > 0)
    throw new MoveRefused(`The old version still has ${count} running container(s). Start it, and finish or cancel its work first`);
}

function copyOldData(oldPath, backups) {
  mkdirSync(backups, { recursive: true });
  const copy = path.join(backups, COPY);
  const pending = `${copy}.pending`;
  rmSync(pending, { force: true });
  const database = new DatabaseSync(oldPath, { readOnly: true });
  try {
    database.prepare('VACUUM INTO ?').run(pending);
  } finally {
    database.close();
  }
  chmodSync(pending, 0o600);
  const copied = new DatabaseSync(pending, { readOnly: true });
  const [{ integrity_check: answer }] = copied.prepare('PRAGMA integrity_check').all();
  copied.close();
  if (answer !== 'ok' || !hasPythonData(pending)) throw new Error(`The copy of the old data is damaged: ${answer}`);
  renameSync(pending, copy);
  return copy;
}

function holdLocks(databasePath, names) {
  const versions = versionsFolder(databasePath);
  const held = [];
  for (const name of names) {
    const lock = holdLock(versions, name);
    if (lock) held.push(lock);
    else {
      for (const each of held) each.release();
      throw new MoveRefused(
        name === 'update'
          ? 'An update is running. Wait until it has ended'
          : 'Nightdokk is running. Stop it first: press Ctrl+C in its terminal',
      );
    }
  }
  return () => held.forEach((lock) => lock.release());
}

const podmanProgram = (args) => spawnSync('podman', args, { encoding: 'utf8' });

function installPackages(code) {
  const { status } = spawnSync(process.execPath, ['scripts/run.mjs', 'setup'], { cwd: code, stdio: 'inherit' });
  if (status !== 0) throw new MoveRefused('The packages of the new version could not be installed. Nothing was moved');
}

class ServerMove {
  #places;
  #tools;

  constructor(places, tools = {}) {
    this.#places = places;
    this.#tools = { podman: podmanProgram, install: installPackages, start: runVersion, node: process.versions.node, ...tools };
  }

  async move() {
    const { code, project, newPath, back } = this.#places;
    if (!hasNodeServer(code)) throw new MoveRefused('This checkout does not have the new server yet. Get it first: git pull');
    this.#requireTwoFiles();
    if (isMoveOpen(this.#places)) this.#prepare();
    else console.log('Nothing has to be moved');
    const env = { ...process.env, NIGHTDOKK_PROJECT_DIR: project, NIGHTDOKK_DB_PATH: newPath };
    const ended = await this.#tools.start(code, ['start', '--here'], env);
    if (ended !== 0) console.error(`Nightdokk ended with an error. To start the old version with your old data: ${back}`);
    return ended;
  }

  #requireTwoFiles() {
    const { oldPath, newPath } = this.#places;
    if (oldPath === newPath && !existsSync(markerOf(newPath))) throw new MoveRefused(SAME_FILE);
  }

  #prepare() {
    const { code, oldPath, newPath, backups } = this.#places;
    const { podman, install, node } = this.#tools;
    requireNode(code, node);
    const release = holdLocks(oldPath, ['supervisor', 'update']);
    try {
      requireNoWork(oldPath);
      requireNoAgent(oldPath, podman);
      install(code);
      const copy = copyOldData(oldPath, backups);
      const marker = markerOf(newPath);
      mkdirSync(path.dirname(marker), { recursive: true });
      writeFileSync(`${marker}.pending`, `${JSON.stringify({ from: oldPath, copy, at: new Date().toISOString() }, null, 2)}\n`);
      renameSync(`${marker}.pending`, marker);
      console.log(`Your old data stays in ${oldPath}, and a copy of it is in ${copy}`);
    } finally {
      release();
    }
  }

  async startOld() {
    const { project, oldPath, newPath } = this.#places;
    if (oldPath === newPath) throw new MoveRefused(SAME_FILE);
    const version = chosenVersion(oldPath, project);
    if (!version || !existsSync(version.folder)) {
      throw new MoveRefused(
        'No installed version is left to start. The file docs/development.md says how to go back, under "Changing to the new server"',
      );
    }
    const release = holdLocks(newPath, ['supervisor']);
    rmSync(markerOf(newPath), { force: true });
    release();
    const env = { ...process.env, NIGHTDOKK_PROJECT_DIR: project, NIGHTDOKK_DB_PATH: oldPath };
    return this.#tools.start(version.folder, ['start'], env);
  }
}

export async function runMove(places, args, tools) {
  const move = new ServerMove(places, tools);
  const isBack = args.includes('--old');
  try {
    return await (isBack ? move.startOld() : move.move());
  } catch (error) {
    if (!(error instanceof MoveRefused)) throw error;
    console.error(isBack ? error.message : `${error.message}\nTo go on with the old version until then: ${places.back}`);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const from = args.includes('--from') ? args[args.indexOf('--from') + 1] : null;
  process.exit(await runMove(placesOf(process.env, realpathSync.native(process.cwd()), from), args));
}
