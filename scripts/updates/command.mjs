import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { Installer, removeUnused } from './install.mjs';
import { Programs } from './programs.mjs';
import { holdLock, UpdateStore, versionsFolder } from './store.mjs';

const LIMIT_MS = 30 * 60_000;
const STOPPED = 'The update was stopped';

function waitingVersion(update) {
  return update?.phase === 'ready' ? update.to : (update?.waiting ?? null);
}

function keptFolders({ current, previous, update }) {
  return [current, previous, waitingVersion(update)].filter(Boolean).map(({ folder }) => folder);
}

export class UpdateCommand {
  #code;
  #databasePath;
  #installerOptions;
  #programs;
  #project;
  #versions;

  constructor({ code, project, databasePath, programs = new Programs(), ...installerOptions }) {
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

  async run({ to = null } = {}) {
    const lock = holdLock(this.#versions, 'update');
    if (!lock) throw new Error('Another update is already running');
    const store = new UpdateStore(this.#versions);
    const tooLong = setTimeout(() => this.stop('The update took longer than 30 minutes'), LIMIT_MS);
    try {
      return await this.#prepare(store, to);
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

  async #prepare(store, to) {
    const started = { id: randomUUID(), startedAt: new Date().toISOString() };
    const waiting = waitingVersion(store.read().update);
    const record = (update) => store.change((state) => ({ ...state, project: this.#project, update: { ...started, ...update } })).update;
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
      const running = { commit: await installer.commitOf(this.#code), folder: this.#code };
      const installed = await installer.install({ project: this.#project, running, databasePath: this.#databasePath, to });
      if (this.#programs.stopReason) throw new Error(this.#programs.stopReason);
      if (!installed) return record({ phase: 'already_running', to: running });
      return record({ phase: 'ready', to: installed });
    } catch (error) {
      const problem = this.#programs.stopReason ?? error.message;
      removeUnused(this.#versions, keptFolders(store.read()));
      return record(waiting ? { phase: 'ready', to: waiting, problem } : { phase: 'failed', problem });
    }
  }
}

export async function runUpdate(args, places) {
  const { to } = parseArgs({ args, options: { to: { type: 'string' } } }).values;
  const command = new UpdateCommand(places);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => command.stop());
  process.stdout.on('error', () => {});
  const { phase, problem, to: version } = await command.run({ to }).catch((error) => ({ phase: 'failed', problem: error.message }));
  if (problem) {
    console.error(`Nothing was updated. ${problem}`);
    return 1;
  }
  const name = version.commit.slice(0, 7);
  if (phase === 'already_running') console.log(`Version ${name} already runs, so there is nothing to install`);
  else console.log(`Version ${name} is installed in ${version.folder}. Nightdokk does not switch to it yet`);
  return 0;
}
