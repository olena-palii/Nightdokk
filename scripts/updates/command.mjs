import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { Installer, removeUnused } from './install.mjs';
import { Programs } from './programs.mjs';
import { holdLock, isUnfinished, shareLock, UpdateStore, versionsFolder, withoutPreparation } from './store.mjs';

const LIMIT_MS = 30 * 60_000;
const STOPPED = 'The update was stopped';
const CLAIM_MS = 10_000;
const LOOK_MS = 250;
const DROP_IT = 'To drop that version and run the code of the checkout: npm start -- --here';
const START_WAIT_MS = 1_000;

function isHeld(versions, name) {
  const lock = shareLock(versions, name);
  lock?.release();
  return !lock;
}

function keptFolders({ current, previous, running, update }) {
  const switching = isUnfinished(update) ? [update.from, update.to, update.insteadOf] : [];
  return [running, ...[current, previous, ...switching].filter(Boolean).map(({ folder }) => folder)];
}

function triedUntilNow(update) {
  return update?.phase === 'trying' ? update.to : isUnfinished(update) && update.insteadOf;
}

function shownUpdate(state, commandRuns) {
  if (!state.preparing) return state.update;
  return commandRuns ? { ...state.preparing, phase: 'preparing' } : withoutPreparation(state, 'The update was cut off').update;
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
    const lock = shareLock(this.#versions, 'update');
    try {
      const store = new UpdateStore(this.#versions);
      const state = store.read();
      store.close();
      const { preparing, ...versions } = state;
      return { ...versions, update: shownUpdate(state, !lock), commandRuns: !lock, supervised: isHeld(this.#versions, 'supervisor') };
    } finally {
      lock?.release();
    }
  }

  async run({ to = null, running = null } = {}) {
    const lock = holdLock(this.#versions, 'update', START_WAIT_MS);
    if (!lock) throw new Error('Another update is already running');
    const store = new UpdateStore(this.#versions);
    const tooLong = setTimeout(() => this.stop('The update took longer than 30 minutes'), LIMIT_MS);
    try {
      const update = await this.#prepare(store, to, running);
      return update.phase === 'ready' ? await this.#follow(store, update) : update;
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

  async #follow(store, ready) {
    if (isHeld(this.#versions, 'supervisor')) console.log('Update: switching');
    const claimBy = Date.now() + this.#claimMs;
    while (true) {
      const { update } = store.read();
      if (update.id !== ready.id || ['done', 'failed'].includes(update.phase)) return update;
      if (update.phase === 'trying' && update.problem) return update;
      const waits = update.phase === 'ready' && Date.now() < claimBy;
      if (this.#programs.stopReason || (!waits && update.phase === 'ready') || !isHeld(this.#versions, 'supervisor'))
        return store.read().update;
      await delay(LOOK_MS);
    }
  }

  async #prepare(store, to, runningCommit) {
    const started = { id: randomUUID(), project: this.#project, startedAt: new Date().toISOString() };
    const onStep = (step) => {
      store.change((state) => ({ ...state, preparing: { ...started, step } }));
      console.log(`Update: ${step}`);
    };
    const installer = new Installer({
      ...this.#installerOptions,
      versions: this.#versions,
      run: (...program) => this.#programs.run(...program),
      onStep,
    });
    onStep('starting');
    try {
      removeUnused(this.#versions, keptFolders(store.read()));
      const folder = (isHeld(this.#versions, 'supervisor') && store.read().running) || this.#code;
      const running = { commit: runningCommit ?? (await installer.commitOf(folder)), folder };
      const installed = await installer.install({ project: this.#project, running, databasePath: this.#databasePath, to });
      if (this.#programs.stopReason) throw new Error(this.#programs.stopReason);
      if ((await installer.commitOf(folder)) !== running.commit)
        throw new Error(`${folder} has other code now, so a failed update could not go back. Run npm start again and then update`);
      const result = { ...started, ...(installed ? { phase: 'ready', to: installed } : { phase: 'already_running', to: running }) };
      store.change((state) => {
        const tried = triedUntilNow(state.update);
        if (!installed && state.update?.phase === 'trying') return { ...state, preparing: null };
        return { ...state, preparing: null, update: { ...result, ...(tried && { insteadOf: tried }) } };
      });
      return result;
    } catch (error) {
      const problem = this.#programs.stopReason ?? error.message;
      store.change((state) => withoutPreparation({ ...state, preparing: started }, problem));
      return { phase: 'failed', problem };
    }
  }
}

export function describe({ phase, problem, to, from, image, startAgain = [] }, supervised) {
  const name = to?.commit?.slice(0, 7);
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
      return [from ? `Version ${name} was installed but is not used. ${problem}` : `Nothing was updated. ${problem}`];
    default:
      return [
        problem ? `Version ${name} does not start. ${problem}` : `Version ${name} has not started yet`,
        supervised
          ? 'The running npm start goes on with it. See how it ends: npm run update -- --status'
          : `The next npm start goes on with it. ${DROP_IT}`,
      ];
  }
}

export async function runUpdate(args, places) {
  const options = { to: { type: 'string' }, running: { type: 'string' }, status: { type: 'boolean' } };
  const { to, running, status } = parseArgs({ args, options }).values;
  const command = new UpdateCommand(places);
  if (status) {
    console.log(JSON.stringify(command.status(), null, 2));
    return 0;
  }
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => command.stop());
  process.stdout.on('error', () => {});
  const update = await command.run({ to, running }).catch((error) => ({ phase: 'failed', problem: error.message }));
  const failed = Boolean(update.problem) || update.phase === 'trying';
  for (const line of describe(update, update.phase === 'trying' && command.status().supervised))
    (failed ? console.error : console.log)(line);
  return failed ? 1 : 0;
}
