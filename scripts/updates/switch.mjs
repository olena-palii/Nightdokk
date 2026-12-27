import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { imageSourceHash } from '../image-label.mjs';
import { readPages } from '../site.mjs';
import { isInstalled, unknownMigrations } from './choice.mjs';
import { afterACut, holdLock, UpdateStore, versionsFolder, wantsImage } from './store.mjs';

const POLL_MS = 1_000;
const LOCK_WAIT_MS = 1_000;
const INTERRUPTED = 'The switch was cut off before the new version was healthy';
export const SWITCHING = ['claimed', 'trying'];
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
  const hashOf = (file) =>
    createHash('sha256')
      .update(readFileSync(path.join(folder, file)))
      .digest('hex');
  return Object.fromEntries(SUPERVISOR_FILES.map((file) => [file, existsSync(path.join(folder, file)) ? hashOf(file) : null]));
}

function imageOf(folder) {
  return imageSourceHash(path.join(folder, 'containers'));
}

export function forgetImage({ NIGHTDOKK_DB_PATH, NIGHTDOKK_SESSION_IMAGE: built }, folder) {
  const versions = versionsFolder(NIGHTDOKK_DB_PATH);
  if (!existsSync(path.join(versions, 'state.db'))) return;
  const store = new UpdateStore(versions);
  try {
    store.change((state) => {
      const { current, sessionImage = built, update } = state;
      if (
        !wantsImage(update) ||
        sessionImage !== built ||
        !existsSync(current?.folder ?? '') ||
        imageOf(current.folder) !== imageOf(folder)
      )
        return null;
      return { ...state, update: { ...update, buildImage: false, image: false } };
    });
  } finally {
    store.close();
  }
}

export class VersionSwitch {
  #copy;
  #databasePath;
  #env;
  #follow;
  #lock;
  #pages = new Map();
  #problem = INTERRUPTED;
  #refused = null;
  #replaced;
  #serving = false;
  #sources;
  #store;
  #trial = null;
  #versions;
  #wentBack = false;

  constructor({ env, follow, code }) {
    const databasePath = env.NIGHTDOKK_DB_PATH;
    const versions = versionsFolder(databasePath);
    this.#lock = holdLock(versions, 'supervisor', LOCK_WAIT_MS);
    if (!this.#lock) throw new Error(`Nightdokk already runs with the database ${databasePath}`);
    this.#store = new UpdateStore(versions);
    this.#versions = versions;
    this.#copy = path.join(versions, 'before-update.db');
    this.#databasePath = databasePath;
    this.#env = env;
    this.#follow = follow;
    this.#replaced = path.join(versions, 'replaced.db');
    this.#sources = sourcesOf(code);
    this.#saveRunning(code);
    if (follow) this.#beginAnew();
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
    if (this.#store.read().update?.phase === 'trying') return;
    const unknown = unknownMigrations(this.#databasePath, folder);
    if (unknown.length > 0) console.warn(`Warning: this code is older than your database and does not know ${unknown.join(', ')}`);
  }

  hooks() {
    return {
      next: (folder, tools) => this.#next(folder, tools),
      accept: (folder) => this.#accept(folder),
      failed: (problem) => this.#failed(problem),
    };
  }

  dropWaiting() {
    this.#settleCutUpdate();
    this.#store.change((state) => {
      if (!['ready', 'claimed'].includes(state.update?.phase)) return null;
      console.log('The update that was waiting is dropped');
      return { ...state, update: { ...state.update, phase: 'failed', problem: 'The code of the checkout was started instead' } };
    });
  }

  watch(restart) {
    let complained = false;
    const poll = setInterval(() => {
      try {
        if (this.#claim()) restart();
      } catch (error) {
        if (!complained) console.error(`Updates cannot be followed: ${error.message}`);
        complained = true;
      }
    }, POLL_MS);
    return () => clearInterval(poll);
  }

  #claim() {
    const { update } = this.#store.read();
    if (!this.#follow || !update || update.id === this.#refused || !this.#serving) return false;
    if (update.phase === 'claimed') return true;
    if (update.phase !== 'ready' || !this.#prepared(update)) return false;
    const claimed = this.#record(update, 'ready', { phase: 'claimed' });
    if (claimed) console.log(`Switching to version ${update.to.commit.slice(0, 7)}`);
    return Boolean(claimed);
  }

  #prepared(update) {
    try {
      this.#pages = new Map([[update.to.folder, readPages(path.join(update.to.folder, 'frontend/dist'))]]);
      return true;
    } catch (error) {
      this.#record(update, update.phase, { phase: 'failed', problem: `The installed version is not complete: ${error.message}` });
      return false;
    }
  }

  #record(update, phase, change, choice = {}) {
    return this.#store.change((state) => {
      if (state.update?.id !== update.id || state.update.phase !== phase) return null;
      return { ...state, ...choice, update: { ...state.update, ...change } };
    });
  }

  #settleCutUpdate() {
    if (this.#store.read().update?.phase !== 'preparing') return;
    const lock = holdLock(this.#versions, 'update');
    if (!lock) return;
    try {
      this.#store.change((state) => (state.update.phase === 'preparing' ? { ...state, update: afterACut(state.update) } : null));
    } catch (error) {
      console.error(`The update that was cut off cannot be saved: ${error.message}`);
    } finally {
      lock.release();
    }
  }

  async #next(folder, tools) {
    this.#serving = false;
    this.#settleCutUpdate();
    const { update } = this.#store.read();
    if (update?.phase !== 'trying') this.#trial = null;
    if (update?.phase === 'trying') return this.#goBack(update, folder, tools);
    const waits = this.#follow && ['ready', 'claimed'].includes(update?.phase);
    if (!waits) return folder;
    if (!existsSync(this.#databasePath)) {
      console.log('There is no database yet, so the update waits until this version has made one');
      return folder;
    }
    try {
      return this.#prepared(update) ? await this.#begin(update, folder, tools) : folder;
    } catch (error) {
      this.#refused = update.id;
      console.error(`The version is not changed: ${error.message}. Start Nightdokk again to try once more`);
      return folder;
    }
  }

  async #begin(update, folder, tools) {
    if (update.phase === 'ready' && !this.#record(update, 'ready', { phase: 'claimed' })) return folder;
    const from = { commit: await tools.output('git', ['rev-parse', '--verify', 'HEAD'], { cwd: folder }), folder };
    if (tools.stopping()) return null;
    if (!from.commit) throw new Error(`the commit of ${folder} cannot be read`);
    const made = (await this.#copyTool(folder, tools, 'make')) !== null;
    if (tools.stopping()) return null;
    if (!made) {
      this.#record(update, 'claimed', { phase: 'failed', problem: 'The database could not be copied, so nothing was changed' });
      return folder;
    }
    const trying = this.#record(update, 'claimed', { phase: 'trying', problem: null, from });
    if (!trying) throw new Error('its state has changed');
    this.#trial = trying.update;
    return update.to.folder;
  }

  #accept(folder) {
    if (!this.#trial) {
      this.#saveRunning(folder);
      if (this.#wentBack) console.log('The version before the update is running again');
      this.#wentBack = false;
      this.#serving = true;
      return true;
    }
    const { from, project, to } = this.#trial;
    try {
      const newImage = imageOf(from.folder) !== imageOf(to.folder) && { buildImage: true };
      const ended = { phase: 'done', finishedAt: new Date().toISOString(), startAgain: this.#changedSources(to.folder), ...newImage };
      if (!this.#record(this.#trial, 'trying', ended, { project, current: to, previous: from, running: to.folder }))
        throw new Error('its state has changed');
    } catch (error) {
      console.error(`The new version cannot be saved: ${error.message}`);
      return false;
    }
    this.#trial = null;
    this.#removeCopy();
    console.log(`Version ${to.commit.slice(0, 7)} is running`);
    this.#serving = true;
    return true;
  }

  #saveRunning(folder) {
    try {
      const sessionImage = this.#env.NIGHTDOKK_SESSION_IMAGE;
      this.#store.change((state) => {
        if (state.running === folder && state.sessionImage === sessionImage) return null;
        return { ...state, running: folder, sessionImage };
      });
    } catch (error) {
      console.error(`The running version cannot be saved: ${error.message}`);
    }
  }

  #beginAnew() {
    try {
      this.#store.change((state) => {
        const { current, update } = state;
        const waits = ['ready', 'claimed'].includes(update?.phase) && { readyAt: new Date().toISOString() };
        const wished = update?.startAgain?.length > 0 && { startAgain: current ? this.#changedSources(current.folder) : [] };
        return waits || wished ? { ...state, update: { ...update, ...waits, ...wished } } : null;
      });
    } catch (error) {
      console.error(`The start of the new scripts cannot be saved: ${error.message}`);
    }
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

  async #goBack(update, folder, tools) {
    const target = this.#trial ? update.from.folder : folder;
    const result = await this.#copyTool(target, tools, 'restore');
    if (tools.stopping()) return null;
    if (result === null) {
      console.error('The database could not be put back. Correct the problem above and start Nightdokk again');
      return null;
    }
    const replaced = result === 'restored' ? this.#replaced : null;
    this.#removeCopy();
    try {
      const failed = { phase: 'failed', problem: this.#problem, finishedAt: new Date().toISOString(), replaced };
      this.#record(update, 'trying', failed);
    } catch (error) {
      console.error(`The failed update cannot be saved: ${error.message}`);
    }
    this.#trial = null;
    this.#problem = INTERRUPTED;
    this.#wentBack = true;
    console.error('The update failed, so the version before it starts again');
    if (replaced) console.error(`The database of the failed version is kept in ${replaced}`);
    return target;
  }

  #copyTool(folder, { output }, action) {
    const backend = path.join(folder, 'backend');
    const python = ['--directory', backend, 'run', '--frozen', 'python', '-m', 'nightdokk', 'update-copy', action];
    return output('uv', python, { env: this.#env });
  }

  #removeCopy() {
    for (const ending of ['', '-wal', '-shm']) {
      try {
        rmSync(this.#copy + ending, { force: true });
      } catch (error) {
        console.error(`The copy of the database could not be removed: ${error.message}`);
      }
    }
  }
}
