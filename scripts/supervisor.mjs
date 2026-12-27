import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

export const RESTART_EXIT_CODE = 75;

const LIMITS = { healthMs: 30_000, stopMs: 70_000, groupMs: 3_000, restarts: 5, withinMs: 60_000 };
const TRY_MS = 2_000;
const PAUSE_MS = 250;
const GROUP_PAUSE_MS = 20;

async function answers(url, signal) {
  while (!signal.aborted) {
    try {
      const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(TRY_MS)]) });
      await response.body?.cancel();
      if (response.ok) return true;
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

async function endGroup(leader, waitMs) {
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

export class Supervisor {
  #backendCommand;
  #healthUrl;
  #limits;
  #running = new Set();
  #stopping = false;

  constructor({ backendCommand, healthUrl, limits = {} }) {
    this.#backendCommand = backendCommand;
    this.#healthUrl = healthUrl;
    this.#limits = { ...LIMITS, ...limits };
  }

  async run(folder, onHealthy = () => {}) {
    let restarts = [];
    while (true) {
      const { healthy, code } = await this.#start(folder, onHealthy);
      if (this.#stopping) return 0;
      if (!healthy) {
        console.error(`The backend did not become healthy at ${this.#healthUrl}`);
        return code === RESTART_EXIT_CODE ? 1 : code || 1;
      }
      if (code !== RESTART_EXIT_CODE) return code;
      const now = Date.now();
      restarts = [...restarts.filter((time) => now - time < this.#limits.withinMs), now];
      if (restarts.length > this.#limits.restarts) {
        console.error('The backend asks for a restart again and again, so Nightdokk stops');
        return 1;
      }
      console.log('Restarting the backend');
    }
  }

  stop() {
    this.#stopping = true;
    this.#endAll();
  }

  hurry() {
    for (const { child } of this.#running) child.kill('SIGINT');
  }

  async #start(folder, onHealthy) {
    const late = new AbortController();
    const deadline = setTimeout(() => {
      late.abort();
      this.#endAll();
    }, this.#limits.healthMs);
    try {
      return await this.#startBefore(late.signal, folder, () => {
        clearTimeout(deadline);
        if (!this.#stopping) onHealthy();
      });
    } finally {
      clearTimeout(deadline);
    }
  }

  async #startBefore(late, folder, onHealthy) {
    const command = await this.#backendCommand(folder, (...program) => this.#output(...program));
    const backend = command && !late.aborted && this.#launch(...command);
    if (!backend) return { healthy: false, code: 1 };
    const healthy = await this.#becomesHealthy(backend, late);
    if (!healthy) this.#end(backend);
    else onHealthy();
    return { healthy, code: await backend.exited };
  }

  async #becomesHealthy(backend, late) {
    const waiting = new AbortController();
    const signal = AbortSignal.any([waiting.signal, late]);
    try {
      return await Promise.race([answers(this.#healthUrl, signal), backend.exited.then(() => false)]);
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
      child.once('close', async (code) => {
        const allEnded = await othersEnded;
        if (!allEnded) console.error(`A program that ${file} started does not end, so Nightdokk stops`);
        this.#running.delete(running);
        resolve(!allEnded || code === null || code < 0 ? 1 : code);
      });
    });
    return running;
  }

  #endAll() {
    for (const running of this.#running) this.#end(running);
  }

  #end({ child, exited }) {
    child.kill('SIGTERM');
    const deadline = setTimeout(() => child.kill('SIGKILL'), this.#limits.stopMs);
    exited.then(() => clearTimeout(deadline));
  }
}
