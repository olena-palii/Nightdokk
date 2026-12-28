import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

export const RESTART_EXIT_CODE = 75;

const LIMITS = {
  healthMs: 30_000,
  pagesMs: 120_000,
  stopMs: 70_000,
  groupMs: 3_000,
  restarts: 5,
  withinMs: 60_000,
  crashPausesMs: [1_000, 5_000, 15_000, 30_000, 60_000],
  stableMs: 10 * 60_000,
};
const STOP_SIGNALS = ['SIGTERM', 'SIGINT', 'SIGHUP', 'SIGQUIT'];
const TRY_MS = 2_000;
const PAUSE_MS = 250;
const GROUP_PAUSE_MS = 20;

export function commitOf(folder) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const { status, stdout } = spawnSync('git', ['--git-dir=.git', '--work-tree=.', 'rev-parse', '--verify', 'HEAD^{commit}'], {
    cwd: folder,
    encoding: 'utf8',
    env,
  });
  return status === 0 ? stdout.trim() : null;
}

async function answers(url, id, signal) {
  while (!signal.aborted) {
    try {
      const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(TRY_MS)]) });
      await response.body?.cancel();
      if (response.ok && response.headers.get('x-nightdokk-start') === id) return true;
    } catch {}
    await delay(PAUSE_MS, undefined, { signal }).catch(() => {});
  }
  return false;
}

function signalGroup(leader, signal) {
  try {
    return process.kill(-leader, signal);
  } catch (error) {
    if (error.code === 'ESRCH') return false;
    if (error.code === 'EPERM') return true;
    throw error;
  }
}

export async function endGroup(leader, waitMs) {
  for (const signal of ['SIGTERM', 'SIGKILL']) {
    if (!signalGroup(leader, signal)) return true;
    const deadline = Date.now() + waitMs;
    while (Date.now() < deadline) {
      await delay(GROUP_PAUSE_MS);
      if (!signalGroup(leader, 0)) return true;
    }
  }
  return false;
}

const ONE_VERSION = { next: (folder) => folder, accept: () => {}, failed: () => false };

export class Supervisor {
  #backend = null;
  #backendCommand;
  #buildPages;
  #commitOf;
  #healthUrl;
  #left = false;
  #limits;
  #restartAsked = false;
  #running = new Set();
  #stopped = new AbortController();
  #stopping = false;

  constructor({ backendCommand, healthUrl, buildPages = async () => new Map(), commitOf: readCommit = commitOf, limits = {} }) {
    this.#commitOf = readCommit;
    this.#backendCommand = backendCommand;
    this.#buildPages = buildPages;
    this.#healthUrl = healthUrl;
    this.#limits = { ...LIMITS, ...limits };
  }

  async run(first, { onHealthy = () => {}, onRestart = () => {}, versions = ONE_VERSION } = {}) {
    let restarts = [];
    let crashes = 0;
    let healthySince = null;
    let version = null;
    let counted = null;
    let crashed = null;
    let folder = first;
    const show = (pages) => {
      healthySince = Date.now();
      onHealthy(pages);
    };
    const recovers = async (code) => {
      const wait = this.#limits.crashPausesMs[crashes++];
      if (wait === undefined) {
        console.error(`The backend ended with ${code}, and it is not started again`);
        return false;
      }
      console.error(`The backend ended with ${code}. It is started again in ${wait / 1000} seconds`);
      onRestart();
      await pause(wait);
      crashed = { folder, code };
      return true;
    };
    const pause = (milliseconds) => delay(milliseconds, undefined, { signal: this.#stopped.signal }).catch(() => {});
    const versionOf = (name) => {
      const commit = this.#commitOf(name);
      return commit && `${commit} in ${name}`;
    };
    const tools = { pause, stopping: () => this.#stopping };
    while (true) {
      folder = await versions.next(folder, tools);
      if (this.#stopping) return 0;
      if (folder === null) return 1;
      this.#restartAsked = false;
      const recovery = crashed?.folder === folder ? crashed : null;
      crashed = null;
      if (!recovery) version = versionOf(folder);
      const refusal = () => {
        const found = versionOf(folder);
        if (!recovery) version = found;
        if (!recovery || (found && found === version)) return null;
        const reason = found && version ? 'changed since the start' : 'has no commit that Git can read';
        return `The code in ${folder} ${reason}, so Nightdokk stops. Run npm start to use it`;
      };
      const { healthy, code, asked, problem, refused } = await this.#start(folder, { refusal, accept: versions.accept, onHealthy: show });
      if (this.#stopping) return 0;
      if (!healthy) {
        console.error(problem);
        if (refused) return recovery.code;
        if (!this.#left && (versions.failed(problem) || (healthySince && !asked && (await recovers(code))))) continue;
        return code === RESTART_EXIT_CODE ? 1 : code || 1;
      }
      if (this.#left) return 1;
      if (version !== counted || Date.now() - healthySince >= this.#limits.stableMs) crashes = 0;
      counted = version;
      if (this.#restartAsked) {
        onRestart();
        continue;
      }
      if (asked) return code;
      if (code !== RESTART_EXIT_CODE) {
        if (await recovers(code)) continue;
        return code;
      }
      const now = Date.now();
      restarts = [...restarts.filter((time) => now - time < this.#limits.withinMs), now];
      if (restarts.length > this.#limits.restarts) {
        console.error('The backend asks for a restart again and again, so Nightdokk stops');
        return 1;
      }
      console.log('Restarting the backend');
      onRestart();
    }
  }

  restart() {
    if (!this.#backend || this.#stopping || this.#restartAsked) return;
    this.#restartAsked = true;
    this.#end(this.#backend, 'SIGUSR1');
  }

  stop() {
    this.#stopping = true;
    this.#stopped.abort();
    this.#endAll();
  }

  hurry() {
    for (const { child } of this.#running) child.kill('SIGINT');
  }

  async #start(folder, { refusal, accept, onHealthy }) {
    const late = new AbortController();
    const endAfter = (milliseconds) =>
      setTimeout(() => {
        late.abort();
        this.#endAll();
      }, milliseconds);
    const deadlines = { health: endAfter(this.#limits.healthMs), pages: endAfter(this.#limits.pagesMs) };
    try {
      return await this.#startBefore(late.signal, folder, {
        refusal,
        accept,
        onAnswer: () => clearTimeout(deadlines.health),
        onHealthy: (pages) => {
          clearTimeout(deadlines.pages);
          if (!this.#stopping) onHealthy(pages);
        },
      });
    } finally {
      clearTimeout(deadlines.health);
      clearTimeout(deadlines.pages);
    }
  }

  async #startBefore(late, folder, { refusal, accept, onAnswer, onHealthy }) {
    const output = (...program) => this.#output(...program);
    const command = await this.#backendCommand(folder, output);
    const refused = command && refusal();
    if (refused) return { healthy: false, refused: true, problem: refused };
    const id = randomUUID();
    const backend = command && !late.aborted && this.#launchAs(id, ...command);
    if (!backend) return { healthy: false, code: 1, problem: 'The backend could not be started' };
    const building = this.#buildPages(folder, output).catch((error) => {
      console.error(error.message);
      return null;
    });
    const pages = Promise.race([building, backend.exited.then(() => null)]);
    const answered = await this.#becomesHealthy(backend, id, late);
    if (answered) onAnswer();
    const built = answered ? await pages : null;
    const site = this.#stopping ? null : built;
    if (site === null) this.#endAll();
    else {
      accept(folder);
      this.#backend = backend;
      onHealthy(site);
    }
    const code = await backend.exited;
    this.#backend = null;
    await building;
    const asksAgain = answered && code === RESTART_EXIT_CODE;
    const problem = answered ? 'The start ended before the site was built' : `The backend did not become healthy at ${this.#healthUrl}`;
    return { healthy: site !== null || asksAgain, code, asked: backend.askedToStop, problem };
  }

  #launchAs(id, file, args, options) {
    return this.#launch(file, args, { ...options, env: { ...(options.env ?? process.env), NIGHTDOKK_START: id } });
  }

  async #becomesHealthy(backend, id, late) {
    const waiting = new AbortController();
    const signal = AbortSignal.any([waiting.signal, late]);
    try {
      return await Promise.race([answers(this.#healthUrl, id, signal), backend.exited.then(() => false)]);
    } finally {
      waiting.abort();
    }
  }

  async #output(file, args, options) {
    const program = this.#launch(file, args, { ...options, stdio: ['ignore', 'pipe', 'inherit'] });
    if (!program) return null;
    let text = '';
    program.child.stdout?.setEncoding('utf8').on('data', (part) => (text += part));
    return (await program.exited) === 0 ? text.trim() : null;
  }

  #launch(file, args, options) {
    if (this.#stopping) return null;
    const child = spawn(file, args, { ...options, detached: true });
    const running = { child };
    this.#running.add(running);
    running.exited = new Promise((resolve) => {
      let othersEnded = true;
      child.once('error', (error) => {
        if (child.pid === undefined) console.error(`Failed to run ${file}: ${error.message}`);
      });
      child.once('exit', () => {
        othersEnded = endGroup(child.pid, this.#limits.groupMs).then((allEnded) => {
          if (!allEnded) child.stdout?.destroy();
          return allEnded;
        });
      });
      child.once('close', async (code, signal) => {
        const allEnded = await othersEnded;
        if (!allEnded) console.error(`A program that ${file} started does not end, so Nightdokk stops`);
        this.#left ||= !allEnded;
        this.#running.delete(running);
        running.askedToStop = !running.endedHere && (code === 0 || STOP_SIGNALS.includes(signal));
        resolve(!allEnded || code === null || code < 0 ? 1 : code);
      });
    });
    return running;
  }

  #endAll() {
    for (const running of this.#running) this.#end(running);
  }

  #end(running, signal = 'SIGTERM') {
    const { child, exited } = running;
    running.endedHere ||= child.exitCode === null && child.signalCode === null;
    child.kill(signal);
    const deadline = setTimeout(() => child.kill('SIGKILL'), this.#limits.stopMs);
    exited.then(() => clearTimeout(deadline));
  }
}
