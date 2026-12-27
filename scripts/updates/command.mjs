import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { Installer, removeUnused } from './install.mjs';
import { Programs } from './programs.mjs';
import { afterACut, holdLock, UpdateStore, versionsFolder } from './store.mjs';
import { SWITCHING } from './switch.mjs';

const LIMIT_MS = 30 * 60_000;
const NO_UPDATE = 'none';
const STOPPED = 'The update was stopped';
const CLAIM_MS = 10_000;
const LOOK_MS = 250;
const STATUS_ENDS_MS = 1_000;

function isHeld(versions, name) {
  const lock = holdLock(versions, name);
  lock?.release();
  return !lock;
}

function waitingVersion(update) {
  if (update?.phase === 'ready') return update.to;
  return (update?.phase === 'preparing' && update.waiting) || null;
}

function keptFolders({ current, previous, running, update }) {
  const switching = SWITCHING.includes(update?.phase) ? [update.from, update.to] : [];
  const versions = [current, previous, waitingVersion(update), ...switching].filter(Boolean);
  return [running, ...versions.map(({ folder }) => folder)];
}

export class UpdateCommand {
  #claimMs;
  #code;
  #databasePath;
  #installerOptions;
  #programs;
  #project;
  #versions;

  constructor({ code, project, databasePath, programs = new Programs(), claimMs = CLAIM_MS, ...installerOptions }) {
    this.#claimMs = claimMs;
    this.#code = code;
    this.#databasePath = databasePath;
    this.#installerOptions = installerOptions;
    this.#programs = programs;
    this.#project = project;
    this.#versions = versionsFolder(databasePath);
  }

  stop(reason = STOPPED) {
    return this.#programs.stop(reason);
  }

  status() {
    const store = new UpdateStore(this.#versions);
    let state = store.read();
    const lock = state.update?.phase === 'preparing' && holdLock(this.#versions, 'update');
    if (lock) {
      state = store.read();
      if (state.update.phase === 'preparing') state = { ...state, update: afterACut(state.update) };
      lock.release();
    }
    store.close();
    return { ...state, supervised: isHeld(this.#versions, 'supervisor') };
  }

  async run({ to = null, after = null } = {}) {
    const store = new UpdateStore(this.#versions);
    const lock = this.#lockForUpdate(store);
    if (!lock) {
      store.close();
      throw new Error('Another update is already running');
    }
    const tooLong = setTimeout(() => this.stop('The update took longer than 30 minutes'), LIMIT_MS);
    try {
      const update = await this.#prepare(store, { to, after });
      return update.phase === 'ready' && !update.problem ? await this.#follow(store, update) : update;
    } finally {
      clearTimeout(tooLong);
      try {
        removeUnused(this.#versions, keptFolders(store.read()));
      } finally {
        store.close();
        lock.release();
      }
    }
  }

  #lockForUpdate(store) {
    const lock = holdLock(this.#versions, 'update');
    const { update } = store.read();
    if (lock || update?.phase !== 'preparing') return lock;
    const later = holdLock(this.#versions, 'update', STATUS_ENDS_MS);
    const now = store.read().update;
    if (now.id === update.id && now.phase === 'preparing') return later;
    later?.release();
    return null;
  }

  async #follow(store, ready) {
    if (isHeld(this.#versions, 'supervisor')) console.log('Update: switching');
    const claimBy = Date.now() + this.#claimMs;
    while (true) {
      const { update } = store.read();
      if (update.id !== ready.id || ['done', 'failed'].includes(update.phase)) return update;
      const waits = update.phase === 'ready' && Date.now() < claimBy;
      if (this.#programs.stopReason || (!waits && update.phase === 'ready') || !isHeld(this.#versions, 'supervisor'))
        return store.read().update;
      await delay(LOOK_MS);
    }
  }

  async #prepare(store, { to, after }) {
    const started = { id: randomUUID(), project: this.#project, startedAt: new Date().toISOString() };
    const { waiting } = store.change((state) => {
      if (after !== null && after !== (state.update?.id ?? NO_UPDATE)) throw new Error('Another update has run in the meantime');
      if (SWITCHING.includes(state.update?.phase))
        throw new Error('Nightdokk is switching to another version. If it does not run, npm start finishes that first');
      const update = {
        ...started,
        startAgain: state.update?.startAgain ?? [],
        phase: 'preparing',
        step: 'starting',
        waiting: waitingVersion(state.update),
      };
      return { ...state, update };
    }).update;
    const record = (update) =>
      store.change((state) => ({ ...state, update: { ...started, startAgain: state.update.startAgain, ...update } })).update;
    const onStep = (step) => {
      record({ phase: 'preparing', step, waiting });
      console.log(`Update: ${step}`);
    };
    const installer = new Installer({
      ...this.#installerOptions,
      versions: this.#versions,
      run: (...program) => this.#programs.run(...program),
      onStep,
    });
    try {
      onStep('starting');
      removeUnused(this.#versions, keptFolders(store.read()));
      const folder = (isHeld(this.#versions, 'supervisor') && store.read().running) || this.#code;
      const running = { commit: await installer.commitOf(folder), folder };
      const installed = await installer.install({ project: this.#project, running, databasePath: this.#databasePath, to });
      if (this.#programs.stopReason) throw new Error(this.#programs.stopReason);
      if (!installed) return record({ phase: 'already_running', to: running });
      return record({ phase: 'ready', to: installed, readyAt: new Date().toISOString() });
    } catch (error) {
      const problem = this.#programs.stopReason ?? error.message;
      removeUnused(this.#versions, keptFolders(store.read()));
      return record(waiting ? { phase: 'ready', to: waiting, readyAt: new Date().toISOString(), problem } : { phase: 'failed', problem });
    }
  }
}

export function describe({ phase, problem, to, from, image, startAgain = [], replaced }, supervised) {
  const name = to?.commit?.slice(0, 7);
  if (supervised && SWITCHING.includes(phase))
    return [`The running Nightdokk goes on with the switch to version ${name}. See how it ends: npm run update -- --status`];
  switch (phase) {
    case 'already_running':
      return [`Version ${name} already runs, so there is nothing to install`];
    case 'ready':
      return [`Version ${name} is installed. The running npm start, or else the next one, switches to it`];
    case 'done':
      return [
        `Nightdokk was updated to version ${name}`,
        ...(image ? [`The session image changed. Build it: npm run image:build`] : []),
        ...(startAgain.length > 0 ? [`Stop Nightdokk and run npm start when you can, to use the new ${startAgain.join(', ')}`] : []),
      ];
    case 'failed':
      return [
        from ? `Version ${name} was installed but is not used. ${problem}` : `Nothing was updated. ${problem}`,
        ...(replaced ? [`The database of the failed version is kept in ${replaced}`] : []),
      ];
    case 'trying':
      return [`Nightdokk stopped before version ${name} was healthy. The next npm start goes back to the version before it`];
    default:
      return [`Nightdokk stopped before it switched to version ${name}. The next npm start does that`];
  }
}

export async function runUpdate(args, places) {
  const options = { to: { type: 'string' }, after: { type: 'string' }, status: { type: 'boolean' } };
  const { to, after, status } = parseArgs({ args, options }).values;
  const command = new UpdateCommand(places);
  if (status) {
    console.log(JSON.stringify(command.status(), null, 2));
    return 0;
  }
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => command.stop());
  process.stdout.on('error', () => {});
  const update = await command.run({ to, after }).catch((error) => ({ phase: 'failed', problem: error.message }));
  const failed = Boolean(update.problem) || SWITCHING.includes(update.phase);
  const lines =
    update.problem && update.phase === 'ready'
      ? [`Nothing was updated. ${update.problem}`]
      : describe(update, SWITCHING.includes(update.phase) && command.status().supervised);
  for (const line of lines) (failed ? console.error : console.log)(line);
  return failed ? 1 : 0;
}
