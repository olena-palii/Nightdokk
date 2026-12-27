import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

export const RESTART_EXIT_CODE = 75;

const LIMITS = { healthMs: 30_000, stopMs: 70_000, restarts: 5, withinMs: 60_000 };
const TRY_MS = 2_000;
const PAUSE_MS = 250;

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

function killGroup(child, signal) {
  if (child.pid === undefined) return;
  try {
    process.kill(-child.pid, signal);
  } catch (error) {
    if (error.code !== 'ESRCH' && error.code !== 'EPERM') throw error;
  }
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
    const program = this.#launch(file, args, { ...options, detached: true, stdio: ['ignore', 'pipe', 'inherit'] });
    if (!program) return null;
    let text = '';
    program.child.stdout?.setEncoding('utf8').on('data', (part) => (text += part));
    return (await program.exited) === 0 ? text.trim() : null;
  }

  #launch(file, args, options) {
    if (this.#stopping) return null;
    const child = spawn(file, args, options);
    const running = { child, kill: (signal) => (options.detached ? killGroup(child, signal) : child.kill(signal)) };
    this.#running.add(running);
    running.exited = new Promise((resolve) => {
      const ended = (code) => {
        this.#running.delete(running);
        resolve(code);
      };
      child.once('error', (error) => {
        if (child.pid !== undefined) return;
        console.error(`Failed to run ${file}: ${error.message}`);
        ended(1);
      });
      child.once('close', (code) => ended(code ?? 1));
    });
    return running;
  }

  #endAll() {
    for (const running of this.#running) this.#end(running);
  }

  #end({ kill, exited }) {
    kill('SIGTERM');
    const deadline = setTimeout(() => kill('SIGKILL'), this.#limits.stopMs);
    exited.then(() => clearTimeout(deadline));
  }
}
