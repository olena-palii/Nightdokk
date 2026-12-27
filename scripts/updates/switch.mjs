import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { imageSourceHash } from '../image-label.mjs';
import { readPages } from '../site.mjs';
import { isInstalled, unknownMigrations } from './choice.mjs';
import { holdLock, isUnfinished, UpdateStore, versionsFolder } from './store.mjs';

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
  #failure = null;
  #follow;
  #lock;
  #neitherStarts = false;
  #pages = new Map();
  #serving = false;
  #sources;
  #store;
  #switching = false;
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

  guards(folder) {
    return this.#switching || isInstalled(this.#versions, folder);
  }

  warnAboutOlderCode(folder) {
    if (this.guards(folder) || (this.#follow && this.#read().update?.phase === 'trying')) return;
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
    this.#store.change((state) => {
      if (!isUnfinished(state.update)) return null;
      console.log('The update that was waiting is dropped');
      return { ...state, update: { ...state.update, phase: 'failed', problem: 'The code of the checkout was chosen instead' } };
    });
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
    if (this.#neitherStarts) await this.#waitToTryAgain(tools);
    if (tools.stopping()) return null;
    if (this.#follow && this.#saveAgain()) this.#claim();
    const { update } = this.#read();
    if (!this.#follow || update?.phase !== 'trying') return this.#before;
    if (this.#failure?.id === update.id) {
      console.error('The update failed, so the version before it starts again');
      return update.from.folder;
    }
    this.#failure = null;
    this.#trial = update;
    this.#switching = true;
    return update.to.folder;
  }

  async #waitToTryAgain(tools) {
    const failure = this.#failure;
    this.#failure = null;
    this.#neitherStarts = false;
    if (failure) {
      const problem = `${failure.problem}, and the version before it does not start either`;
      this.#finish(failure.id, { problem });
      console.error(problem);
    }
    console.error(`No version starts, so this is tried again in ${PAUSE_MS / 1000} seconds`);
    await tools.pause(PAUSE_MS);
  }

  #accept(folder) {
    const finishedAt = new Date().toISOString();
    if (this.#trial) {
      const { id, from, project, to } = this.#trial;
      const done = { phase: 'done', problem: null, finishedAt, startAgain: this.#changedSources(to.folder) };
      this.#finish(id, done, { project, current: to, previous: from, running: folder });
      console.log(`Version ${to.commit.slice(0, 7)} is running`);
    } else if (this.#failure) {
      const { id, problem } = this.#failure;
      this.#finish(id, { phase: 'failed', problem, finishedAt }, { running: folder });
      console.log('The version before the update is running again');
    }
    this.#before = folder;
    this.#trial = null;
    this.#failure = null;
    this.#switching = false;
    this.#serving = true;
  }

  #finish(id, result, versions = {}) {
    this.#save((state) => ({ ...state, ...versions, update: state.update?.id === id ? { ...state.update, ...result } : state.update }));
  }

  #changedSources(folder) {
    const now = sourcesOf(folder);
    return SUPERVISOR_FILES.filter((file) => now[file] !== this.#sources[file]);
  }

  #failed(problem) {
    if (this.#trial) this.#failure = { id: this.#trial.id, problem };
    else this.#neitherStarts = this.#switching;
    return this.#switching;
  }
}
