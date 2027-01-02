import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { backendEnv } from './backend-env.mjs';
import { nodeProblem } from './node-version.mjs';
import { chosenVersion, hasNodeData, hasNodeServer, hasPythonData, isEmptyDatabase, runVersion } from './updates/choice.mjs';
import { holdLock, realPath, shareLock, versionsFolder } from './updates/store.mjs';

const URL_NAMESPACE = Buffer.from('6ba7b8119dad11d180b400c04fd430c8', 'hex');
const COPY = 'before-the-new-server-';
const PENDING = '.pending';
const OWN_PLACES = ['NIGHTDOKK_DB_PATH', 'NIGHTDOKK_BACKUP_DIR'];
const SHOWN = 10;
const PODMAN_MS = 30_000;
const LOCK_WAIT_MS = 1_000;
const COMMAND = 'npm run move-server';
const GO_ON_WITH_OLD = `To go on with the old version and your old data: ${COMMAND} -- --old`;
const LEAVE = '--leave-commits';
const LIVE_STATES = ['running', 'paused', 'stopping'];
const OVER = "('completed', 'failed', 'cancelled')";
const DOCS = 'docs/development.md, under "Changing to the new server"';
const RUNS = 'Nightdokk is running. Stop it first: press Ctrl+C in its terminal';
const UPDATES = 'An update is running. Wait until it has ended';
const MOVES = `${COMMAND} already runs, or the Nightdokk that it started. Stop it first: press Ctrl+C in its terminal`;

const ASKS_FOR_LOCK = `
import fcntl, sys
try:
    with open(sys.argv[1]) as lock:
        fcntl.flock(lock, fcntl.LOCK_SH | fcntl.LOCK_NB)
    print("free")
except FileNotFoundError:
    print("free")
except BlockingIOError:
    print("held")
`;

const heldWhileRunning = [];

const databaseLockOf = (databasePath) => `${realPath(databasePath)}.lock`;

function pythonOfUv(code, args) {
  const program = ['--directory', path.join(code, 'backend'), 'run', '--frozen', 'python', ...args];
  return spawnSync('uv', program, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
}

function leftServer(name, lockFile) {
  const { stdout } = spawnSync('lsof', ['-t', lockFile], { encoding: 'utf8' });
  const processes = stdout?.trim().split(/\s+/).join(' ');
  const how = processes ? `: kill ${processes}` : '. To find its process: ps ax | grep -E "nightdokk|server/src/start/main.ts"';
  return new Error(`${name} Nightdokk still runs without its start scripts. End it first${how}`);
}

function refuseLeftOldServer(oldPath, code, python) {
  const lockFile = databaseLockOf(oldPath);
  const { status, stdout } = python(code, ['-c', ASKS_FOR_LOCK, lockFile]);
  const answer = status === 0 ? stdout.trim() : null;
  if (answer === 'held') throw leftServer('An old', lockFile);
  if (answer !== 'free')
    throw new Error('Python did not answer, so nobody knows whether an old Nightdokk still runs. Run npm run setup and try again');
}

function refuseLeftNewServer(newPath) {
  const lockFile = databaseLockOf(newPath);
  if (!existsSync(lockFile)) return;
  const lock = shareLock(path.dirname(lockFile), path.basename(lockFile, '.lock'));
  if (!lock) throw leftServer('A new', lockFile);
  lock.release();
}

const markerOf = (oldPath) => path.join(versionsFolder(oldPath), 'moved.json');

function hasMarker(oldPath) {
  try {
    return Boolean(JSON.parse(readFileSync(markerOf(oldPath), 'utf8')));
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return false;
    throw error;
  }
}

export function placesOf(env, code) {
  const settings = backendEnv(env, code);
  const project = settings.NIGHTDOKK_PROJECT_DIR;
  const oldPath = path.join(project, 'data/nightdokk.db');
  const newPath = path.join(project, 'data/server/nightdokk.db');
  return {
    ...{ settings, code, project, oldPath, newPath },
    isNormal: versionsFolder(settings.NIGHTDOKK_DB_PATH) === versionsFolder(newPath),
    isMoved: hasMarker(oldPath),
    backups: path.join(project, 'data/backups'),
  };
}

function otherOldData({ settings, oldPath }) {
  const databasePath = settings.NIGHTDOKK_DB_PATH;
  if (realPath(databasePath) === realPath(oldPath) || !hasPythonData(databasePath)) return null;
  return (
    `${databasePath} holds data of the old server. This version cannot open it, and ${COMMAND} cannot move it, ` +
    `because it knows only ${oldPath}. How to go on with the old version: ${DOCS}`
  );
}

export function startProblem(env, code) {
  const places = placesOf(env, code);
  const { settings, oldPath, isNormal, isMoved } = places;
  const databasePath = settings.NIGHTDOKK_DB_PATH;
  const other = otherOldData(places);
  if (other) return other;
  if (hasPythonData(databasePath)) {
    return `${databasePath} holds data of the old server, which this version cannot open. Leave NIGHTDOKK_DB_PATH empty and run: ${COMMAND}`;
  }
  if (!isNormal || isMoved || !hasPythonData(oldPath)) return null;
  return `Your data is still that of the old server. To move to the new one: ${COMMAND}\n${GO_ON_WITH_OLD}`;
}

export function holdOldServerBack(env, code) {
  const { oldPath, isNormal } = placesOf(env, code);
  if (isNormal) {
    const lock = holdLock(versionsFolder(oldPath), 'supervisor', LOCK_WAIT_MS);
    if (!lock) throw new Error(`The old version still runs with ${oldPath}. Stop it first: press Ctrl+C in its terminal`);
    heldWhileRunning.push(lock);
  }
  const problem = startProblem(env, code);
  if (problem) throw new Error(problem);
}

export function databaseInUse(env, code) {
  const { settings, oldPath, isNormal, isMoved } = placesOf(env, code);
  return isNormal && !isMoved && hasPythonData(oldPath) ? oldPath : settings.NIGHTDOKK_DB_PATH;
}

export function instanceOf(databasePath) {
  const real = existsSync(databasePath) ? realpathSync(databasePath) : databasePath;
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

function titlesOf(databasePath) {
  const database = new DatabaseSync(databasePath, { readOnly: true });
  const titles = (query) =>
    database
      .prepare(query)
      .all()
      .map(({ title }) => title);
  try {
    const canArchive = database.prepare("SELECT 1 FROM pragma_table_info('sessions') WHERE name = 'archived_at'").get();
    const isOver = `(state IN ${OVER}${canArchive ? ' OR archived_at IS NOT NULL' : ''})`;
    return {
      unfinished: [
        ...titles(`SELECT name AS title FROM orchestrator_runs WHERE state NOT IN ${OVER} ORDER BY created_at`),
        ...titles(`SELECT title FROM sessions WHERE orchestrator_run_id IS NULL AND NOT ${isOver} ORDER BY created_at`),
      ],
      unfetched: titles(`SELECT title FROM sessions WHERE branch_fetch_json IS NULL AND ${isOver} ORDER BY created_at`),
      failed: titles(`
        SELECT title FROM sessions
        WHERE json_extract(branch_fetch_json, '$.kind') IN ('failed', 'forbidden_mention') ORDER BY created_at
      `),
    };
  } finally {
    database.close();
  }
}

function listOf(titles) {
  const more = titles.length > SHOWN ? [`and ${titles.length - SHOWN} more`] : [];
  return [...titles.slice(0, SHOWN), ...more].map((title) => `- ${title}`).join('\n');
}

function requireNoWork(databasePath, leavesCommits) {
  const { unfinished, unfetched, failed } = titlesOf(databasePath);
  if (unfinished.length > 0) {
    throw new Error(
      `These runs and sessions are not finished, and the new server would not know them:\n${listOf(unfinished)}\nFinish or cancel them first`,
    );
  }
  if (unfetched.length > 0 && !leavesCommits) {
    throw new Error(
      `The commits of these sessions are not in your project yet:\n${listOf(unfetched)}\n` +
        'Start the old version, wait a minute and try again. ' +
        `If that does not help, or you do not need them: ${COMMAND} -- ${LEAVE}`,
    );
  }
  const left = [...unfetched, ...failed];
  if (left.length === 0) return;
  const folder = path.join(path.dirname(databasePath), 'sessions');
  console.log(`The commits of these sessions are not in your project. Their folders stay in ${folder}:\n${listOf(left)}`);
}

function requireNoAgent(databasePath, podman) {
  const label = `label=nightdokk.instance_id=${instanceOf(databasePath)}`;
  const { status, stdout } = podman(['ps', '--all', '--filter', label, '--format', 'json']);
  if (status !== 0) {
    throw new Error(
      'Podman does not answer, so nobody knows whether an agent still works. Start it first, on a Mac with: podman machine start',
    );
  }
  const count = JSON.parse(stdout).filter(({ State }) => LIVE_STATES.includes(State)).length;
  if (count > 0) throw new Error(`The old version still has ${count} running container(s). Start it, and finish or cancel its work first`);
}

function copyOldData(oldPath, backups) {
  mkdirSync(backups, { recursive: true });
  for (const name of readdirSync(backups)) {
    if (name.startsWith(COPY) && name.endsWith(PENDING)) rmSync(path.join(backups, name), { force: true });
  }
  const day = new Date().toISOString().slice(0, 10);
  const copy = path.join(backups, `${COPY}${day}-${randomUUID().slice(0, 8)}.db`);
  const pending = `${copy}${PENDING}`;
  try {
    const database = new DatabaseSync(oldPath, { readOnly: true });
    try {
      database.prepare('VACUUM INTO ?').run(pending);
    } finally {
      database.close();
    }
    chmodSync(pending, 0o600);
    requireGoodCopy(pending);
    linkSync(pending, copy);
  } finally {
    rmSync(pending, { force: true });
  }
  return copy;
}

function requireGoodCopy(file) {
  const copied = new DatabaseSync(file, { readOnly: true });
  const [{ integrity_check: answer }] = copied.prepare('PRAGMA integrity_check').all();
  copied.close();
  if (answer !== 'ok' || !hasPythonData(file)) throw new Error(`The copy of the old data is damaged: ${answer}`);
}

function requireUsableNewFile(file) {
  if (!existsSync(file) || hasNodeData(file) || (!hasPythonData(file) && isEmptyDatabase(file))) return;
  throw new Error(`${file} exists already and is not a database of the new server. Put it in another folder first`);
}

function saveMove(oldPath, newPath, copy) {
  mkdirSync(path.dirname(newPath), { recursive: true });
  const marker = markerOf(oldPath);
  writeFileSync(`${marker}${PENDING}`, `${JSON.stringify({ copy, at: new Date().toISOString() }, null, 2)}\n`);
  renameSync(`${marker}${PENDING}`, marker);
}

function holdLocks(databasePath, problems) {
  const held = [];
  const release = () => held.forEach((lock) => lock.release());
  for (const [name, problem] of Object.entries(problems)) {
    const lock = holdLock(versionsFolder(databasePath), name);
    if (!lock) {
      release();
      throw new Error(problem);
    }
    held.push(lock);
  }
  return release;
}

const podmanProgram = (args) => spawnSync('podman', args, { encoding: 'utf8', timeout: PODMAN_MS });

function installPackages(code) {
  const { status } = spawnSync(process.execPath, ['scripts/run.mjs', 'setup'], { cwd: code, stdio: 'inherit' });
  if (status !== 0) throw new Error('The packages of the new version could not be installed. Nothing was moved');
}

class ServerMove {
  #read;
  #tools;

  constructor(read, tools = {}) {
    this.#read = read;
    this.#tools = {
      podman: podmanProgram,
      python: pythonOfUv,
      install: installPackages,
      start: runVersion,
      node: process.versions.node,
      ...tools,
    };
  }

  async move({ leavesCommits }) {
    const { code, oldPath } = this.#read();
    if (!hasNodeServer(code)) throw new Error('This checkout does not have the new server yet. Get it first: git pull');
    if (!hasPythonData(oldPath)) {
      console.log('Nothing has to be moved');
      return this.#startNew();
    }
    const release = holdLocks(oldPath, { move: MOVES });
    try {
      if (!this.#read().isMoved) this.#prepare(leavesCommits);
      return await this.#startNew();
    } finally {
      release();
    }
  }

  async #startNew() {
    const { code, settings, newPath, isMoved } = this.#read();
    const ended = await this.#tools.start(code, ['start'], { ...settings, NIGHTDOKK_DB_PATH: newPath });
    if (ended !== 0 && isMoved)
      console.error(`Nightdokk ended with an error. Start it again: npm start\nIf it never starts:${this.wayBack()}`);
    return ended;
  }

  #prepare(leavesCommits) {
    const { code, oldPath, newPath, backups } = this.#read();
    const { podman, python, install, node } = this.#tools;
    requireUsableNewFile(newPath);
    const problem = nodeProblem(code, node);
    if (problem) throw new Error(problem);
    const release = holdLocks(oldPath, { supervisor: RUNS, update: UPDATES });
    try {
      refuseLeftOldServer(oldPath, code, python);
      requireNoWork(oldPath, leavesCommits);
      requireNoAgent(oldPath, podman);
      install(code);
      const copy = copyOldData(oldPath, backups);
      saveMove(oldPath, newPath, copy);
      console.log(`Your old data stays in ${oldPath}, and a copy of it is in ${copy}`);
    } finally {
      release();
    }
  }

  #installedVersion() {
    const { project, oldPath } = this.#read();
    try {
      const version = chosenVersion(oldPath, project);
      return version && existsSync(version.folder) ? version : null;
    } catch {
      return null;
    }
  }

  wayBack() {
    if (!this.#installedVersion()) return `\nHow to go on with the old version: ${DOCS}`;
    return `\n${GO_ON_WITH_OLD}`;
  }

  async startOld() {
    const { settings, oldPath, newPath } = this.#read();
    if (!hasPythonData(oldPath)) throw new Error(`There is no data of the old server in ${oldPath}`);
    const releaseTurn = holdLocks(oldPath, { move: MOVES });
    try {
      const letNewServerStart = holdLocks(newPath, { supervisor: RUNS });
      try {
        holdLocks(oldPath, { supervisor: RUNS })();
        refuseLeftNewServer(newPath);
        this.#takeBack();
        const version = this.#installedVersion();
        if (!version) throw new Error(`No installed version is left to start. What to do: ${DOCS}`);
        return await this.#tools.start(version.folder, ['start'], { ...settings, NIGHTDOKK_DB_PATH: oldPath });
      } finally {
        letNewServerStart();
      }
    } finally {
      releaseTurn();
    }
  }

  #takeBack() {
    const { oldPath, newPath, isMoved } = this.#read();
    rmSync(markerOf(oldPath), { force: true });
    if (!isMoved) return;
    console.log(`What happened in the new server stays in ${newPath}. An agent that still works there goes on without being shown`);
    console.log('Remote access and its devices are again as they were before the move. Check both in Settings');
  }
}

function readOptions(env, code, args) {
  const own = OWN_PLACES.filter((name) => env[name]);
  const other = own.length > 0 && otherOldData(placesOf(env, code));
  if (other) throw new Error(other);
  if (own.length > 0)
    throw new Error(`${COMMAND} works only with the normal folders. Remove ${own.join(' and ')} from your settings first`);
  return parseArgs({ args, options: { old: { type: 'boolean' }, 'leave-commits': { type: 'boolean' } } }).values;
}

export async function runMove(env, code, args, tools) {
  let options;
  try {
    options = readOptions(env, code, args);
  } catch (error) {
    console.error(error.message);
    return 1;
  }
  const move = new ServerMove(() => placesOf(env, code), tools);
  try {
    return await (options.old ? move.startOld() : move.move({ leavesCommits: options['leave-commits'] }));
  } catch (error) {
    console.error(options.old ? error.message : `${error.message}${move.wayBack()}`);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(await runMove(process.env, realpathSync.native(process.cwd()), process.argv.slice(2)));
}
