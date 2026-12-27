import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { imageSourceHash } from '../image-label.mjs';
import { readPages } from '../site.mjs';
import { isInstalled, unknownMigrations } from './choice.mjs';
import { afterACut, holdLock, UpdateStore, versionsFolder } from './store.mjs';

const POLL_MS = 1_000;
const LOCK_WAIT_MS = 1_000;
const PAUSE_MS = 15_000;
export const SUPERVISOR_FILES = [
  'scripts/auth-status.mjs',
  'scripts/backend-env.mjs',
  'scripts/image-label.mjs',
  'scripts/ports.mjs',
  'scripts/run.mjs',
  'scripts/site.mjs',
  'scripts/supervisor.mjs',
  'scripts/updates/choice.mjs',
  'scripts/updates/store.mjs',
  'scripts/updates/switch.mjs',
];

function sourcesOf(folder) {
  const hashOf = (file) => {
    try {
      return createHash('sha256')
        .update(readFileSync(path.join(folder, file)))
        .digest('hex');
    } catch {
      return null;
    }
  };
  return Object.fromEntries(SUPERVISOR_FILES.map((file) => [file, hashOf(file)]));
}

function imageOf(folder) {
  return imageSourceHash(path.join(folder, 'containers'));
}

function commitOf(folder) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const { status, stdout } = spawnSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: folder, encoding: 'utf8', env });
  return status === 0 ? stdout.trim() : null;
}

export class VersionSwitch {
  #before;
  #complained = false;
  #databasePath;
  #dropped = null;
  #follow;
  #lock;
  #pages = new Map();
  #problem = null;
  #serving = false;
  #sources;
  #store;
  #trial = null;
  #unsaved = [];
  #versions;

  constructor({ env, follow, code }) {
    const databasePath = env.NIGHTDOKK_DB_PATH;
    const versions = versionsFolder(databasePath);
    this.#lock = holdLock(versions, 'supervisor', LOCK_WAIT_MS);
    if (!this.#lock) throw new Error(`Nightdokk already runs with the database ${databasePath}`);
    this.#store = new UpdateStore(versions);
    this.#versions = versions;
    this.#databasePath = databasePath;
    this.#follow = follow;
    this.#before = code;
    this.#sources = sourcesOf(code);
    this.#save((state) => ({ ...state, running: code }));
  }

  close() {
    this.#store.close();
    this.#lock.release();
  }

  pagesOf(folder) {
    if (!isInstalled(this.#versions, folder)) return null;
    return this.#pages.get(folder) ?? readPages(path.join(folder, 'frontend/dist'));
  }

  warnAboutOlderCode(folder) {
    if (this.#follow && !this.#dropped && this.#read().update?.phase === 'trying') return;
    const unknown = unknownMigrations(this.#databasePath, folder);
    if (unknown.length > 0) console.warn(`Warning: this code is older than your database and does not know ${unknown.join(', ')}`);
  }

  hooks() {
    return {
      next: (_folder, tools) => this.#next(tools),
      accept: (folder) => this.#accept(folder),
      failed: (problem) => this.#failed(problem),
    };
  }

  dropWaiting() {
    this.#settleCutUpdate();
    const { update } = this.#read();
    if (['ready', 'trying'].includes(update?.phase)) this.#dropped = update.id;
  }

  watch(restart) {
    const poll = setInterval(() => {
      if (!this.#saveAgain() || !this.#follow || !this.#serving) return;
      if (!this.#claim()) return;
      this.#serving = false;
      restart();
    }, POLL_MS);
    return () => clearInterval(poll);
  }

  #read() {
    return this.#unsaved.reduce((state, edit) => edit(state) ?? state, this.#store.read());
  }

  #save(edit) {
    this.#unsaved.push(edit);
    return this.#saveAgain();
  }

  #saveAgain() {
    try {
      while (this.#unsaved.length > 0) {
        this.#store.change(this.#unsaved[0]);
        this.#unsaved.shift();
      }
      this.#complained = false;
      return true;
    } catch (error) {
      this.#complain(error);
      return false;
    }
  }

  #complain(error) {
    if (!this.#complained) console.error(`The state of the update cannot be read or saved, so this is tried again: ${error.message}`);
    this.#complained = true;
  }

  #claim() {
    try {
      const { update } = this.#store.read();
      if (update?.phase === 'trying') return true;
      if (update?.phase !== 'ready') return false;
      const edit = this.#prepared(update.to.folder);
      const claimed = this.#store.change((state) => {
        if (state.update?.id !== update.id || state.update.phase !== 'ready') return null;
        return { ...state, update: { ...state.update, ...edit } };
      });
      if (claimed?.update.phase !== 'trying') return false;
      console.log(`Switching to version ${update.to.commit.slice(0, 7)}`);
      return true;
    } catch (error) {
      this.#complain(error);
      return false;
    }
  }

  #prepared(folder) {
    try {
      this.#pages = new Map([[folder, readPages(path.join(folder, 'frontend/dist'))]]);
      const image = imageOf(folder) !== imageOf(this.#before);
      return { phase: 'trying', problem: null, from: { commit: commitOf(this.#before), folder: this.#before }, image };
    } catch (error) {
      return { phase: 'failed', problem: `The installed version is not complete: ${error.message}` };
    }
  }

  #settleCutUpdate() {
    if (this.#store.read().update?.phase !== 'preparing') return;
    const lock = holdLock(this.#versions, 'update', 0, 'BEGIN IMMEDIATE');
    if (!lock) return;
    try {
      this.#store.change((state) => (state.update.phase === 'preparing' ? { ...state, update: afterACut(state.update) } : null));
    } catch (error) {
      this.#complain(error);
    } finally {
      lock.release();
    }
  }

  async #next(tools) {
    while (!tools.stopping()) {
      try {
        return await this.#choose(tools);
      } catch (error) {
        this.#complain(error);
        await tools.pause(POLL_MS);
      }
    }
    return null;
  }

  async #choose(tools) {
    this.#serving = false;
    this.#trial = null;
    if (this.#dropped) return this.#before;
    this.#settleCutUpdate();
    if (this.#follow && this.#saveAgain()) this.#claim();
    const { update } = this.#read();
    if (!this.#follow || update?.phase !== 'trying') return this.#before;
    if (this.#problem) {
      const before = [update.from.folder, this.#before].find((folder) => this.#unknownTo(folder) === null);
      if (before) {
        console.error('The update failed, so the version before it starts again');
        return before;
      }
      await this.#waitToTryAgain(update, this.#unknownTo(update.from.folder), tools);
      if (tools.stopping()) return null;
    }
    this.#trial = update;
    return update.to.folder;
  }

  #unknownTo(folder) {
    try {
      const unknown = unknownMigrations(this.#databasePath, folder);
      return unknown.length > 0 ? `does not know ${unknown.join(', ')}` : null;
    } catch (error) {
      return `cannot be compared with the database: ${error.message}`;
    }
  }

  async #waitToTryAgain(update, unknown, tools) {
    const problem = `The version before it ${unknown}, so it cannot start. ${this.#problem}`;
    this.#problem = null;
    this.#save((state) => (state.update?.id === update.id ? { ...state, update: { ...state.update, problem } } : null));
    console.error(`${problem}. The new version is tried again in ${PAUSE_MS / 1000} seconds`);
    await tools.pause(PAUSE_MS);
  }

  #accept(folder) {
    const finishedAt = new Date().toISOString();
    if (this.#trial) {
      const { from, project, to } = this.#trial;
      const done = { phase: 'done', problem: null, finishedAt, startAgain: this.#changedSources(to.folder) };
      this.#finish(done, { project, current: to, previous: from, running: folder });
      console.log(`Version ${to.commit.slice(0, 7)} is running`);
    } else if (this.#problem) {
      this.#finish({ phase: 'failed', problem: this.#problem, finishedAt }, { running: folder });
      console.log('The version before the update is running again');
    } else if (this.#dropped) {
      this.#drop(this.#dropped);
    }
    this.#dropped = null;
    this.#before = folder;
    this.#trial = null;
    this.#problem = null;
    this.#serving = true;
  }

  #drop(id) {
    const dropped = { phase: 'failed', problem: 'The code of the checkout was started instead' };
    this.#save((state) =>
      state.update?.id === id && ['ready', 'trying'].includes(state.update.phase)
        ? { ...state, update: { ...state.update, ...dropped } }
        : null,
    );
    console.log('The update that was waiting is dropped');
  }

  #finish(result, versions) {
    this.#save((state) => (state.update?.phase === 'trying' ? { ...state, ...versions, update: { ...state.update, ...result } } : null));
  }

  #changedSources(folder) {
    const now = sourcesOf(folder);
    return SUPERVISOR_FILES.filter((file) => now[file] !== this.#sources[file]);
  }

  #failed(problem) {
    if (!this.#trial) return false;
    this.#problem = problem;
    return true;
  }
}
