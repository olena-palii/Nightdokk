import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { Installer, removeUnused } from './install.mjs';
import { Programs } from './programs.mjs';
import { holdLock, isOpen, shareLock, UpdateStore, versionsFolder } from './store.mjs';

const LIMIT_MS = 30 * 60_000;
const STOPPED = 'The update was stopped';
const CLAIM_MS = 10_000;
const LOOK_MS = 250;
const TAKEOVER_MS = 15_000;
const START_WAIT_MS = 1_000;

function isHeld(versions, name) {
  const lock = shareLock(versions, name);
  lock?.release();
  return !lock;
}

function keptFolders({ current, previous, running, update }) {
  const versions = [current, previous, ...(isOpen(update) ? [update.from, update.to] : [])];
  return [running, ...versions.filter(Boolean).map(({ folder }) => folder)];
}

function shownUpdate(update, commandRuns) {
  if (commandRuns) return update?.step ? { ...update, phase: 'preparing' } : update;
  return update?.phase === 'preparing' ? { ...update, phase: 'failed', problem: 'The update was cut off' } : update;
}

function datedVersion(current, update) {
  return current && update?.phase === 'done' ? { ...current, installedAt: update.finishedAt } : current;
}

export class UpdateCommand {
  #claimMs;
  #code;
  #databasePath;
  #installerOptions;
  #programs;
  #project;
  #takeoverMs;
  #versions;

  constructor({
    code,
    project,
    databasePath,
    programs = new Programs(),
    claimMs = CLAIM_MS,
    takeoverMs = TAKEOVER_MS,
    ...installerOptions
  }) {
    this.#claimMs = claimMs;
    this.#takeoverMs = takeoverMs;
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

  status(startedAt) {
    const lock = shareLock(this.#versions, 'update');
    try {
      const store = new UpdateStore(this.#versions);
      const state = store.read();
      store.close();
      const update = shownUpdate(state.update, !lock);
      const supervised = isHeld(this.#versions, 'supervisor');
      return { ...state, update, commandRuns: !lock, supervised, startAgain: needsStart(update, startedAt) };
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
      return isOpen(update) && !update.problem ? await this.#follow(store, update) : update;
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

  async #follow(store, { id }) {
    if (!isHeld(this.#versions, 'supervisor')) return store.read().update;
    console.log('Update: switching');
    const claimBy = Date.now() + this.#claimMs;
    let seen = Date.now();
    while (true) {
      const { update } = store.read();
      if (update.id !== id || !isOpen(update) || update.problem) return update;
      const isLate = update.phase === 'ready' && Date.now() >= claimBy;
      const isSupervised = isHeld(this.#versions, 'supervisor');
      if (isSupervised) seen = Date.now();
      const isGone = !isSupervised && (update.phase !== 'trying' || Date.now() - seen >= this.#takeoverMs);
      if (this.#programs.stopReason || isLate || isGone) break;
      await delay(LOOK_MS);
    }
    const { update } = store.read();
    return { ...update, isUnfinished: update.id === id && update.phase === 'trying' };
  }

  async #prepare(store, to, runningCommit) {
    const started = { id: randomUUID(), project: this.#project, startedAt: new Date().toISOString() };
    const save = (closed, open) =>
      store.change(({ update, ...state }) => ({
        ...state,
        current: datedVersion(state.current, update),
        update: isOpen(update) ? { ...update, step: null, ...open(update) } : { ...started, ...closed },
      }));
    const onStep = (step) => {
      save({ phase: 'preparing', step }, () => ({ step }));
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
      const state = store.read();
      removeUnused(this.#versions, keptFolders(state));
      const running = await this.#runningVersion(state, runningCommit, installer);
      const installed = await installer.install({
        project: this.#project,
        running,
        databasePath: this.#databasePath,
        to,
        always: isOpen(state.update),
      });
      if (this.#programs.stopReason) throw new Error(this.#programs.stopReason);
      if (!running.isSaved && (await installer.commitOf(running.folder)) !== running.commit)
        throw new Error(`${running.folder} has other code now, so a failed update could not go back. Run npm start again and then update`);
      if (!installed) {
        const result = { phase: 'already_running', to: running.shown };
        save(result, () => ({}));
        return result;
      }
      return save({ phase: 'ready', ...installed }, () => ({ ...started, ...installed, problem: null })).update;
    } catch (error) {
      const result = { phase: 'failed', problem: this.#programs.stopReason ?? error.message };
      save(result, () => ({ problem: result.problem }));
      return result;
    }
  }

  async #runningVersion({ running, page, update }, commit, installer) {
    if (update.phase === 'trying') return { ...update.from, shown: update.from, isSaved: true };
    const supervised = isHeld(this.#versions, 'supervisor') && running;
    const folder = supervised || this.#code;
    const version = { commit: commit ?? (await installer.commitOf(folder)), folder };
    return { ...version, shown: (supervised && page) || version };
  }
}

function needsStart(update, startedAt) {
  if (update?.phase !== 'done' || !update.startAgain?.length) return false;
  return startedAt === undefined ? null : update.finishedAt >= startedAt;
}

export function describe({ phase, problem, to, from, startAgain = [] }, supervised) {
  const name = to?.commit?.slice(0, 7);
  const restart = startAgain.length > 0 ? [`Stop Nightdokk and run npm start when you can, to use the new ${startAgain.join(', ')}`] : [];
  switch (phase) {
    case 'already_running':
      return [`Version ${name} already runs, so there is nothing to install`];
    case 'ready':
      return [`Version ${name} is installed. The running npm start, or else the next one, switches to it`];
    case 'done':
      return [`Nightdokk was updated to version ${name}`, ...restart];
    case 'failed':
      return [from ? `Version ${name} was installed but is not used. ${problem}` : `Nothing was updated. ${problem}`, ...restart];
    default:
      return [
        problem ? `Version ${name} does not start. ${problem}` : `Version ${name} has not started yet`,
        supervised
          ? 'The running npm start goes on with it. See how it ends: npm run update -- --status'
          : 'The next npm start goes on with it',
        'A corrected version takes its place: npm run update',
      ];
  }
}

export async function runUpdate(args, places) {
  const options = { to: { type: 'string' }, running: { type: 'string' }, status: { type: 'boolean' } };
  const { to, running, status } = parseArgs({ args, options }).values;
  const command = new UpdateCommand(places);
  if (status) {
    console.log(JSON.stringify(command.status(process.env.NIGHTDOKK_STARTED_AT), null, 2));
    return 0;
  }
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => command.stop());
  process.stdout.on('error', () => {});
  const update = await command.run({ to, running }).catch((error) => ({ phase: 'failed', problem: error.message }));
  const failed = Boolean(update.problem || update.isUnfinished);
  for (const line of describe(update, update.phase === 'trying' && command.status().supervised))
    (failed ? console.error : console.log)(line);
  return failed ? 1 : 0;
}
