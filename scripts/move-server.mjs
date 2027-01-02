import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { backendEnv } from './backend-env.mjs';
import { chosenVersion, hasNodeData, hasNodeServer, hasPythonData, runVersion } from './updates/choice.mjs';
import { holdLock, versionsFolder } from './updates/store.mjs';

const URL_NAMESPACE = Buffer.from('6ba7b8119dad11d180b400c04fd430c8', 'hex');
const COPY = 'before-the-new-server.db';
const SHOWN = 10;
const PODMAN_MS = 30_000;
const COMMAND = 'npm run move-server';
const GO_ON_WITH_OLD = `To go on with the old version and your old data: ${COMMAND} -- --old`;
const LEAVE = '--leave-commits';
const LIVE_STATES = ['running', 'paused', 'stopping'];
const OVER = "('completed', 'failed', 'cancelled')";
const DOCS = 'docs/development.md, under "Changing to the new server"';
const NEEDS_A_FILE = [
  'NIGHTDOKK_DB_PATH names your old data, and the new server needs a file of its own.',
  `Leave the setting as it is for now, and name a new file: ${COMMAND} -- --to <new file>`,
].join('\n');

const markerOf = (oldPath) => path.join(versionsFolder(oldPath), 'moved.json');

function movedTo(oldPath) {
  try {
    return JSON.parse(readFileSync(markerOf(oldPath), 'utf8')).to;
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return null;
    throw error;
  }
}

export function placesOf(env, code, to = null) {
  const settings = backendEnv(env, code);
  const project = settings.NIGHTDOKK_PROJECT_DIR;
  const isOwn = Boolean(env.NIGHTDOKK_DB_PATH);
  const oldPath = isOwn ? settings.NIGHTDOKK_DB_PATH : path.join(project, 'data/nightdokk.db');
  const chosen = isOwn ? to && path.resolve(to) : path.join(project, 'data/server/nightdokk.db');
  const saved = movedTo(oldPath);
  const moved = saved && !isOwn ? chosen : saved;
  return {
    settings,
    code,
    project,
    isOwn,
    oldPath,
    moved,
    chosen,
    newPath: moved ?? chosen,
    backups: settings.NIGHTDOKK_BACKUP_DIR ?? path.join(path.dirname(oldPath), 'backups'),
  };
}

export function startProblem(env, code) {
  const { oldPath, moved, isOwn } = placesOf(env, code);
  if (!hasPythonData(oldPath)) return null;
  if (!moved) return `Your data is still that of the old server. To move to the new one: ${COMMAND}\n${GO_ON_WITH_OLD}`;
  return isOwn ? `NIGHTDOKK_DB_PATH still names your old data. Set it to ${moved}` : null;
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

function requireNode(code, version) {
  const { engines } = JSON.parse(readFileSync(path.join(code, 'server/package.json'), 'utf8'));
  const needed = engines.node.replace(/^>=/, '');
  const [[major, minor], [neededMajor, neededMinor]] = [version, needed].map((text) => text.split('.').map(Number));
  if (major > neededMajor || (major === neededMajor && minor >= neededMinor)) return;
  throw new Error(`The new server needs Node ${needed} or newer, and this is ${version}. Install it from https://nodejs.org`);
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

function requireFreeFile(file, oldPath) {
  if (hasPythonData(file)) throw new Error(`${file} holds data of the old server. Name a new file`);
  if (existsSync(file) && !hasNodeData(file))
    throw new Error(`${file} exists already and is not a database of the new server. Name a new file`);
  if (path.dirname(versionsFolder(file)) === path.dirname(versionsFolder(oldPath))) {
    throw new Error(
      `${file} is in the folder of your old data, and the two servers would share their files. Name a file in another folder`,
    );
  }
}

function saveMove(oldPath, newPath, copy) {
  mkdirSync(path.dirname(newPath), { recursive: true });
  const marker = markerOf(oldPath);
  writeFileSync(`${marker}.pending`, `${JSON.stringify({ to: newPath, copy, at: new Date().toISOString() }, null, 2)}\n`);
  renameSync(`${marker}.pending`, marker);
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

const RUNS = 'Nightdokk is running. Stop it first: press Ctrl+C in its terminal';
const UPDATES = 'An update is running. Wait until it has ended';
const MOVES = `${COMMAND} already runs, or the Nightdokk that it started. Stop it first: press Ctrl+C in its terminal`;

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
    this.#tools = { podman: podmanProgram, install: installPackages, start: runVersion, node: process.versions.node, ...tools };
  }

  async move({ isNamed, leavesCommits }) {
    const { code, oldPath } = this.#read();
    if (!hasNodeServer(code)) throw new Error('This checkout does not have the new server yet. Get it first: git pull');
    if (!hasPythonData(oldPath)) {
      if (isNamed && !hasNodeData(oldPath))
        throw new Error(`There is no data of the old server in ${oldPath}. Check the setting NIGHTDOKK_DB_PATH`);
      console.log('Nothing has to be moved');
      return this.#startNew();
    }
    const release = holdLocks(oldPath, { move: MOVES });
    try {
      const { moved, chosen } = this.#read();
      if (moved && isNamed && chosen !== moved) throw new Error(`Your data is moved already, to ${moved}. Leave out --to`);
      if (!moved) this.#prepare(isNamed, leavesCommits);
      return await this.#startNew();
    } finally {
      release();
    }
  }

  async #startNew() {
    const { code, settings, oldPath, newPath, isOwn, moved } = this.#read();
    if (moved && isOwn) console.log(`From now on set NIGHTDOKK_DB_PATH to ${moved}`);
    const databasePath = isOwn && !moved ? oldPath : newPath;
    const ended = await this.#tools.start(code, ['start'], { ...settings, NIGHTDOKK_DB_PATH: databasePath });
    if (ended !== 0 && moved)
      console.error(`Nightdokk ended with an error. Start it again: npm start\nIf it never starts:${this.wayBack()}`);
    return ended;
  }

  #prepare(isNamed, leavesCommits) {
    const { code, oldPath, newPath, isOwn, backups } = this.#read();
    const { podman, install, node } = this.#tools;
    if (isNamed && !isOwn) throw new Error('--to is only for a file that NIGHTDOKK_DB_PATH names. Leave it out');
    if (!newPath) throw new Error(NEEDS_A_FILE);
    requireFreeFile(newPath, oldPath);
    requireNode(code, node);
    const release = holdLocks(oldPath, { supervisor: RUNS, update: UPDATES });
    try {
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
    const { settings, oldPath, moved } = this.#read();
    if (!hasPythonData(oldPath)) {
      throw new Error(`There is no data of the old server in ${oldPath}. If you changed NIGHTDOKK_DB_PATH for the move, set it back first`);
    }
    const release = holdLocks(oldPath, { move: MOVES });
    try {
      if (moved) {
        if (existsSync(path.dirname(moved))) holdLocks(moved, { supervisor: RUNS })();
        console.log(`What happened in the new server stays in ${moved}. An agent that still works there goes on without being shown`);
      }
      rmSync(markerOf(oldPath), { force: true });
      const version = this.#installedVersion();
      if (!version) throw new Error(`No installed version is left to start. What to do: ${DOCS}`);
      return await this.#tools.start(version.folder, ['start'], { ...settings, NIGHTDOKK_DB_PATH: oldPath });
    } finally {
      release();
    }
  }
}

export async function runMove(env, code, args, tools) {
  const isNamed = args.includes('--to');
  const to = isNamed ? args[args.indexOf('--to') + 1] : null;
  if (isNamed && (!to || to.startsWith('--'))) {
    console.error(`Name the new file: ${COMMAND} -- --to <new file>`);
    return 1;
  }
  const move = new ServerMove(() => placesOf(env, code, to), tools);
  const isBack = args.includes('--old');
  try {
    return await (isBack ? move.startOld() : move.move({ isNamed, leavesCommits: args.includes(LEAVE) }));
  } catch (error) {
    console.error(isBack ? error.message : `${error.message}${move.wayBack()}`);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(await runMove(process.env, realpathSync.native(process.cwd()), process.argv.slice(2)));
}
