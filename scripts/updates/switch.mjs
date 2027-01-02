import path from 'node:path';
import { readPages } from '../site.mjs';
import { commitOf } from '../supervisor.mjs';
import { hasNodeServer, isInstalled, isLost, newerCheckoutHint, otherServer, unknownMigrations } from './choice.mjs';
import { gitIdsOf } from './git-ids.mjs';
import { canBeKept } from './keeper.mjs';
import { holdLock, isOpen, stateFile, UpdateStore, versionsFolder } from './store.mjs';

const POLL_MS = 1_000;
const LOCK_WAIT_MS = 1_000;
const PAUSE_MS = 15_000;
export const SUPERVISOR_FILES = [
  'scripts/auth-status.mjs',
  'scripts/backend-env.mjs',
  'scripts/image-label.mjs',
  'scripts/move-server.mjs',
  'scripts/node-version.mjs',
  'scripts/ports.mjs',
  'scripts/process-groups.mjs',
  'scripts/run.mjs',
  'scripts/sign-in-mark.mjs',
  'scripts/site.mjs',
  'scripts/supervisor.mjs',
  'scripts/updates/choice.mjs',
  'scripts/updates/git-ids.mjs',
  'scripts/updates/keeper.mjs',
  'scripts/updates/store.mjs',
  'scripts/updates/switch.mjs',
];

export const sourcesOf = (folder) => gitIdsOf(folder, SUPERVISOR_FILES);

export class VersionSwitch {
  #before;
  #code;
  #complained = false;
  #databasePath;
  #failure = null;
  #follow;
  #kept;
  #lock;
  #open = null;
  #project;
  #serving = false;
  #shown = null;
  #sources;
  #store;
  #takeover = null;
  #unsaved = null;
  #versions;

  constructor({ env, follow, code, kept = null }) {
    const databasePath = env.NIGHTDOKK_DB_PATH;
    const versions = versionsFolder(databasePath);
    this.#lock = holdLock(versions, 'supervisor', LOCK_WAIT_MS);
    if (!this.#lock) throw new Error(`Nightdokk already runs with the database ${databasePath}`);
    this.#store = new UpdateStore(versions);
    this.#versions = versions;
    this.#databasePath = databasePath;
    this.#project = env.NIGHTDOKK_PROJECT_DIR;
    this.#follow = follow;
    this.#before = code;
    this.#code = code;
    this.#sources = sourcesOf(code);
    this.#kept = kept;
    const { update, problem } = kept?.start ?? {};
    if (problem) this.#failure = { id: update, problem };
  }

  get stateFile() {
    return stateFile(this.#versions);
  }

  get loadedScripts() {
    return this.#kept?.files ?? this.#sources;
  }

  get takeover() {
    return this.#takeover;
  }

  close() {
    this.#store.close();
    this.#lock.release();
  }

  pagesOf(folder) {
    return isInstalled(this.#versions, folder) ? readPages(path.join(folder, 'frontend/dist')) : null;
  }

  earlierPages() {
    try {
      return this.#open && this.pagesOf(this.#open.from.folder);
    } catch {
      return null;
    }
  }

  guards(folder) {
    return Boolean(this.#open) || isInstalled(this.#versions, folder);
  }

  warnAboutOlderCode(folder) {
    if (this.guards(folder) || (this.#follow && this.#store.read().update?.phase === 'trying')) return;
    if (hasNodeServer(folder) && otherServer(this.#databasePath, folder)) return;
    const unknown = unknownMigrations(this.#databasePath, folder);
    if (unknown.length > 0) console.warn(`Warning: this code is older than your database and does not know ${unknown.join(', ')}`);
  }

  newerCheckoutHint() {
    return isInstalled(this.#versions, this.#before) ? newerCheckoutHint(this.#project, this.#before) : null;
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
      if (!this.#claim(showPages)) return;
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

  #claim(showPages) {
    const state = this.#attempt(() => {
      const found = this.#store.read();
      if (this.#isDecided(found)) return found;
      const { update, ...rest } = this.#store.change((now) => (this.#isDecided(now) ? now : this.#decide(now, showPages)));
      const version = update.to?.commit.slice(0, 7);
      if (update.problem) console.error(update.problem);
      else if (update.phase === 'trying') console.log(`Switching to version ${version}`);
      else if (update.phase === 'done')
        console.log(`The page of version ${version} is shown. Nightdokk did not restart, because nothing else changed`);
      return { ...rest, update };
    });
    return state?.update?.phase === 'trying';
  }

  #isDecided({ update }) {
    return !isOpen(update) || (update.phase === 'trying' && !this.#serving);
  }

  #decide(state, showPages) {
    const { project, to, phase, keepsBackend } = state.update;
    const folder = this.#shownFolder(state);
    const from = { commit: commitOf(folder), folder };
    const finishedAt = new Date().toISOString();
    const decided = (change, versions) => ({ ...state, ...versions, update: { ...state.update, ...change } });
    const failure = this.#serving && this.#incomplete(state.update);
    if (failure) return decided({ ...failure, phase: 'failed', finishedAt });
    if (!this.#serving || phase !== 'ready' || keepsBackend !== this.#before) return decided({ phase: 'trying', problem: null, from });
    if (this.#shown !== to.folder) showPages(this.pagesOf(to.folder));
    this.#shown = to.folder;
    return decided({ ...this.#resultOf(to.folder), from, finishedAt }, { project, current: to, previous: from, page: to });
  }

  #shownFolder({ running, page }) {
    return page && running === this.#before ? page.folder : this.#before;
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

  #choose(state) {
    const { update } = state;
    this.#before = this.#shownFolder(state);
    if (canBeKept(this.#before)) this.#code = this.#before;
    let folder = this.#before;
    if (this.#follow && update?.phase === 'trying') {
      this.#open = update;
      if (this.#failure?.id !== update.id) this.#failure = this.#incomplete(update);
      if (this.#failure) console.error('The update failed, so the version before it starts again');
      folder = (this.#failure ? update.from : update.to).folder;
      if (this.#needsItsOwnScripts(folder)) return this.#handOver(folder, update);
    }
    this.#unsaved = (now) => ({ ...now, running: folder, page: null });
    this.#saveResult();
    return folder;
  }

  #isKept(folder) {
    return Boolean(this.#kept?.isThere()) && canBeKept(folder);
  }

  #needsItsOwnScripts(folder) {
    if (!this.#isKept(folder)) return false;
    const its = sourcesOf(folder);
    return SUPERVISOR_FILES.some((file) => its[file] !== this.#sources[file]);
  }

  #handOver(folder, { id, from }) {
    const problem = this.#failure?.problem;
    const before = canBeKept(from.folder) ? from.folder : this.#code;
    this.#takeover = { folder, back: problem ? null : before, update: id, problem };
    console.log('Nightdokk starts again with the start scripts of that version');
    return null;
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
    this.#before = folder;
    this.#shown = folder;
    this.#open = null;
    this.#failure = null;
    this.#serving = true;
  }

  #resultOf(folder) {
    const loaded = this.#isKept(folder) ? this.#kept.files : this.#sources;
    const now = gitIdsOf(folder, Object.keys(loaded));
    const startAgain = Object.keys(loaded).filter((file) => now[file] !== loaded[file]);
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
