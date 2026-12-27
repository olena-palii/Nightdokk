import { spawn } from 'node:child_process';
import { endGroup } from '../supervisor.mjs';

const END_MS = 5_000;
const SHOWN_LINES = 15;

export class Programs {
  #endMs;
  #running = new Set();
  #stopReason = null;
  #stopped = null;

  constructor({ endMs = END_MS } = {}) {
    this.#endMs = endMs;
  }

  get stopReason() {
    return this.#stopReason;
  }

  async run(file, args, options = {}) {
    if (this.#stopReason) throw new Error(this.#stopReason);
    const child = spawn(file, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    const said = { stdout: '', stderr: '' };
    for (const stream of ['stdout', 'stderr']) child[stream].setEncoding('utf8').on('data', (part) => (said[stream] += part));
    this.#running.add(child);
    const code = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    }).finally(() => this.#running.delete(child));
    await this.#stopped;
    if (this.#stopReason) throw new Error(this.#stopReason);
    if (code === 0) return said.stdout.trim();
    const lines = `${said.stderr.trim() || said.stdout.trim()}`.split('\n').slice(-SHOWN_LINES);
    throw new Error(`${file} ${args[0]} failed: ${lines.join('\n')}`);
  }

  stop(reason) {
    this.#stopReason ??= reason;
    this.#stopped ??= Promise.all([...this.#running].map(({ pid }) => pid && endGroup(pid, this.#endMs)));
    return this.#stopped;
  }
}
