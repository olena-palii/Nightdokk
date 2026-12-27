import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { imageSourceHash } from '../image-label.mjs';
import { readPages } from '../site.mjs';
import { isInstalled, unknownMigrations } from './choice.mjs';
import { holdLock, openUpdate, readyUpdate, UpdateStore, versionsFolder, withoutCutPreparation } from './store.mjs';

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

function hasOtherImage(folder, image) {
  try {
    return imageOf(folder) !== image;
  } catch {
    return true;
  }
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
  #switching = null;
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
    return Boolean(this.#switching) || isInstalled(this.#versions, folder);
  }

  warnAboutOlderCode(folder) {
    if (this.guards(folder) || (this.#follow && this.#read().switching)) return;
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
      if (!readyUpdate(state) && !state.switching) return null;
      console.log('The update that was waiting is dropped');
      const update = { ...openUpdate(state), phase: 'failed', problem: 'The code of the checkout was chosen instead' };
      return { ...withoutCutPreparation(this.#versions, state), switching: null, update };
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
      const { switching, ...found } = this.#store.read();
      const ready = readyUpdate(found);
      if (!ready) return Boolean(switching);
      const claim = this.#claimOf(ready, switching?.from);
      const claimed = this.#store.change((state) => {
        if (readyUpdate(state)?.id !== ready.id) return null;
        return claim.problem
          ? { ...withoutCutPreparation(this.#versions, state), update: claim }
          : { ...state, update: null, switching: claim };
      });
      if (claimed?.switching?.id !== ready.id) return Boolean(claimed?.switching);
      console.log(`Switching to version ${ready.to.commit.slice(0, 7)}`);
      return true;
    } catch (error) {
      this.#complain(error);
      return false;
    }
  }

  #claimOf({ phase: _ready, ...update }, before) {
    const { folder } = update.to;
    try {
      this.#pages = new Map([[folder, readPages(path.join(folder, 'frontend/dist'))]]);
      const from = before ?? { commit: commitOf(this.#before), folder: this.#before };
      return { ...update, problem: null, from, image: hasOtherImage(from.folder, imageOf(folder)) };
    } catch (error) {
      return { ...update, phase: 'failed', problem: `The installed version is not complete: ${error.message}` };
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
    this.#switching = this.#follow ? this.#read().switching : null;
    if (!this.#switching) return this.#before;
    const { id, from, to } = this.#switching;
    if (this.#failure?.id === id) {
      console.error('The update failed, so the version before it starts again');
      return from.folder;
    }
    this.#failure = null;
    this.#trial = this.#switching;
    return to.folder;
  }

  async #waitToTryAgain(tools) {
    const failure = this.#failure;
    this.#failure = null;
    this.#neitherStarts = false;
    if (failure) {
      const problem = `${failure.problem}, and the version before it does not start either`;
      this.#save((state) => (state.switching?.id === failure.id ? { ...state, switching: { ...state.switching, problem } } : null));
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
    this.#switching = null;
    this.#serving = true;
  }

  #finish(id, result, versions) {
    this.#save((state) => {
      if (state.switching?.id !== id) return null;
      const update = readyUpdate(state) ?? { ...state.switching, ...result };
      return { ...withoutCutPreparation(this.#versions, state), ...versions, switching: null, update };
    });
  }

  #changedSources(folder) {
    const now = sourcesOf(folder);
    return SUPERVISOR_FILES.filter((file) => now[file] !== this.#sources[file]);
  }

  #failed(problem) {
    if (this.#trial) this.#failure = { id: this.#trial.id, problem };
    else this.#neitherStarts = Boolean(this.#switching);
    return Boolean(this.#switching);
  }
}
