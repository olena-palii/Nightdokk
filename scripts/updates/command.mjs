import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { imageSourceHash } from '../image-label.mjs';
import { Installer, removeUnused } from './install.mjs';
import { Programs } from './programs.mjs';
import { holdLock, isOpen, shareLock, UpdateStore, versionsFolder } from './store.mjs';

const LIMIT_MS = 30 * 60_000;
const STOPPED = 'The update was stopped';
const CLAIM_MS = 10_000;
const LOOK_MS = 250;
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
      const ended = isOpen(update) && !update.problem ? await this.#follow(store, update) : update;
      return { ...ended, image: update.image };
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
    while (true) {
      const { update } = store.read();
      if (update.id !== id || !isOpen(update) || update.problem) return update;
      const isLate = update.phase === 'ready' && Date.now() >= claimBy;
      if (this.#programs.stopReason || isLate || !isHeld(this.#versions, 'supervisor')) break;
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
        const result = { phase: 'already_running', to: { commit: running.commit, folder: running.folder } };
        save(result, () => ({}));
        return result;
      }
      const { update } = save({ phase: 'ready', to: installed }, () => ({ ...started, to: installed, problem: null }));
      return { ...update, image: imageOf(running.folder) !== imageOf(installed.folder) };
    } catch (error) {
      const result = { phase: 'failed', problem: this.#programs.stopReason ?? error.message };
      save(result, () => ({ problem: result.problem }));
      return result;
    }
  }

  async #runningVersion({ running, update }, commit, installer) {
    if (update.phase === 'trying') return { ...update.from, isSaved: true };
    const folder = (isHeld(this.#versions, 'supervisor') && running) || this.#code;
    return { commit: commit ?? (await installer.commitOf(folder)), folder };
  }
}

function imageOf(folder) {
  try {
    return imageSourceHash(path.join(folder, 'containers'));
  } catch {
    return null;
  }
}

function needsStart(update, startedAt) {
  if (update?.phase !== 'done' || !update.startAgain?.length) return false;
  return startedAt === undefined ? null : update.finishedAt >= startedAt;
}

export function describe({ phase, problem, to, from, image, startAgain = [] }, supervised) {
  const name = to?.commit?.slice(0, 7);
  const buildImage = image ? [`The session image changed. Build it when version ${name} runs: npm run image:build`] : [];
  const restart = startAgain.length > 0 ? [`Stop Nightdokk and run npm start when you can, to use the new ${startAgain.join(', ')}`] : [];
  switch (phase) {
    case 'already_running':
      return [`Version ${name} already runs, so there is nothing to install`];
    case 'ready':
      return [`Version ${name} is installed. The running npm start, or else the next one, switches to it`, ...buildImage];
    case 'done':
      return [`Nightdokk was updated to version ${name}`, ...buildImage, ...restart];
    case 'failed':
      return [from ? `Version ${name} was installed but is not used. ${problem}` : `Nothing was updated. ${problem}`, ...restart];
    default:
      return [
        problem ? `Version ${name} does not start. ${problem}` : `Version ${name} has not started yet`,
        supervised
          ? 'The running npm start goes on with it. See how it ends: npm run update -- --status'
          : 'The next npm start goes on with it',
        'A corrected version takes its place: npm run update',
        ...buildImage,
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
