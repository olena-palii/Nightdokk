import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { readPages } from '../site.mjs';
import { commitOf } from '../supervisor.mjs';
import { isInstalled, isLost, unknownMigrations } from './choice.mjs';
import { holdLock, isOpen, stateFile, UpdateStore, versionsFolder } from './store.mjs';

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

export function sourcesOf(folder) {
  const gitIdOf = (file) => {
    try {
      const content = readFileSync(path.join(folder, file));
      return createHash('sha1').update(`blob ${content.length}\0`).update(content).digest('hex');
    } catch {
      return null;
    }
  };
  return Object.fromEntries(SUPERVISOR_FILES.map((file) => [file, gitIdOf(file)]));
}

export class VersionSwitch {
  #backend = null;
  #before;
  #complained = false;
  #databasePath;
  #failure = null;
  #follow;
  #lock;
  #open = null;
  #serving = false;
  #sources;
  #store;
  #unsaved = null;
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
  }

  get stateFile() {
    return stateFile(this.#versions);
  }

  get loadedScripts() {
    return this.#sources;
  }

  close() {
    this.#store.close();
    this.#lock.release();
  }

  pagesOf(folder) {
    return isInstalled(this.#versions, folder) ? readPages(path.join(folder, 'frontend/dist')) : null;
  }

  guards(folder) {
    return Boolean(this.#open) || isInstalled(this.#versions, folder);
  }

  warnAboutOlderCode(folder) {
    if (this.guards(folder) || (this.#follow && this.#store.read().update?.phase === 'trying')) return;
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

  refuseAnOpenUpdate() {
    if (isOpen(this.#store.read().update))
      throw new Error('An update is not finished. Finish it with npm start, or install a corrected version with npm run update');
  }

  watch({ restart, showPages }) {
    const poll = setInterval(() => {
      if (!this.#serving || !this.#saveResult() || !this.#follow) return;
      if (this.#changesOnlyThePage(showPages) || !this.#claim()) return;
      this.#serving = false;
      restart();
    }, POLL_MS);
    return () => clearInterval(poll);
  }

  #attempt(action) {
    try {
      const state = action();
      this.#complained = false;
      return state;
    } catch (error) {
      if (!this.#complained) console.error(`The state of the update cannot be read or saved, so this is tried again: ${error.message}`);
      this.#complained = true;
      return null;
    }
  }

  #saveResult() {
    if (this.#unsaved && this.#attempt(() => this.#store.change(this.#unsaved))) this.#unsaved = null;
    return !this.#unsaved;
  }

  #keepsThisBackend(update) {
    return this.#serving && update?.phase === 'ready' && update.keepsBackend === this.#backend && !this.#incomplete(update);
  }

  #changesOnlyThePage(showPages) {
    let changes = false;
    this.#attempt(() => {
      const { update } = this.#store.read();
      changes = this.#keepsThisBackend(update);
      if (!changes) return;
      const { id, project, to } = update;
      if (to.folder !== this.#before) showPages(this.pagesOf(to.folder));
      this.#before = to.folder;
      const from = { commit: commitOf(this.#backend), folder: this.#backend };
      const result = { ...this.#resultOf(to.folder), from, finishedAt: new Date().toISOString() };
      this.#store.change((state) =>
        state.update.id === id
          ? { ...state, project, current: to, previous: from, page: to, update: { ...state.update, ...result } }
          : state,
      );
      console.log(`The page of version ${to.commit.slice(0, 7)} is shown. Nightdokk did not restart, because nothing else changed`);
    });
    return changes;
  }

  #claim() {
    const state = this.#attempt(() => {
      const found = this.#store.read();
      if (!isOpen(found.update) || (found.update.phase === 'trying' && !this.#serving)) return found;
      const from = { commit: commitOf(this.#before), folder: this.#before };
      const claimed = this.#store.change(({ update, ...rest }) => {
        if (this.#keepsThisBackend(update)) return { ...rest, update };
        const failure = this.#serving && this.#incomplete(update);
        const change = failure
          ? { ...failure, phase: 'failed', finishedAt: new Date().toISOString() }
          : { phase: 'trying', problem: null, from };
        return { ...rest, update: { ...update, ...change } };
      });
      if (claimed.update.phase === 'ready') return claimed;
      if (claimed.update.problem) console.error(claimed.update.problem);
      else console.log(`Switching to version ${claimed.update.to.commit.slice(0, 7)}`);
      return claimed;
    });
    return state?.update?.phase === 'trying';
  }

  async #next({ pause, stopping }) {
    this.#serving = false;
    this.#open = null;
    if (this.#failure?.neither) await this.#waitToTryAgain(pause);
    if (!stopping() && this.#follow && this.#saveResult()) this.#claim();
    this.#unsaved = null;
    while (!stopping()) {
      const state = this.#attempt(() => this.#store.read());
      if (state) return this.#choose(state);
      await pause(POLL_MS);
    }
    return null;
  }

  #choose({ update }) {
    let folder = this.#before;
    if (this.#follow && update?.phase === 'trying') {
      this.#open = update;
      if (this.#failure?.id !== update.id) this.#failure = this.#incomplete(update);
      if (this.#failure) console.error('The update failed, so the version before it starts again');
      folder = (this.#failure ? update.from : update.to).folder;
    }
    this.#attempt(() => this.#store.change((state) => ({ ...state, running: folder, page: null })));
    return folder;
  }

  #incomplete({ id, to }) {
    try {
      this.pagesOf(to.folder);
      return null;
    } catch (error) {
      return { id, problem: `The installed version is not complete: ${error.message}` };
    }
  }

  async #waitToTryAgain(pause) {
    const { id, problem } = this.#failure;
    this.#failure = null;
    this.#attempt(() =>
      this.#store.change((state) => (state.update.id === id ? { ...state, update: { ...state.update, problem } } : state)),
    );
    console.error(`${problem}. This is tried again in ${PAUSE_MS / 1000} seconds`);
    await pause(PAUSE_MS);
  }

  #accept(folder) {
    if (this.#open) {
      const { id, from, project, to } = this.#open;
      const healthy = this.#failure ? from : to;
      const versions = this.#failure ? null : { project, current: to, previous: from };
      const result = { ...this.#resultOf(folder), finishedAt: new Date().toISOString() };
      this.#unsaved = (state) => {
        const change = state.update.id === id ? result : { from: healthy };
        const kept = isLost(state.current) ? { current: null } : {};
        return { ...state, ...(versions ?? kept), running: folder, page: null, update: { ...state.update, ...change } };
      };
      this.#saveResult();
      console.log(this.#failure ? 'The version before the update is running again' : `Version ${to.commit.slice(0, 7)} is running`);
    }
    this.#backend = folder;
    this.#before = folder;
    this.#open = null;
    this.#failure = null;
    this.#serving = true;
  }

  #resultOf(folder) {
    const now = sourcesOf(folder);
    const startAgain = SUPERVISOR_FILES.filter((file) => now[file] !== this.#sources[file]);
    return this.#failure ? { phase: 'failed', problem: this.#failure.problem, startAgain } : { phase: 'done', problem: null, startAgain };
  }

  #failed(problem) {
    if (!this.#open) return false;
    if (this.#failure)
      this.#failure = {
        ...this.#failure,
        neither: true,
        problem: `${this.#failure.problem}, and the version before it does not start either`,
      };
    else this.#failure = { id: this.#open.id, problem };
    return true;
  }
}
