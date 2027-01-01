import { spawn } from 'node:child_process';
import { endGroup } from '../process-groups.mjs';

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

  async run(file, args, { stdin = 'ignore', limitMs, ...options } = {}) {
    if (this.#stopReason) throw new Error(this.#stopReason);
    const child = spawn(file, args, { ...options, stdio: [stdin, 'pipe', 'pipe'], detached: true });
    const said = { stdout: '', stderr: '' };
    for (const stream of ['stdout', 'stderr']) child[stream].setEncoding('utf8').on('data', (part) => (said[stream] += part));
    this.#running.add(child);
    let ended = null;
    const endLate = () => {
      ended = endGroup(child.pid, this.#endMs);
    };
    const tooLong = limitMs && child.pid && setTimeout(endLate, limitMs);
    const code = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    }).finally(() => {
      clearTimeout(tooLong);
      this.#running.delete(child);
    });
    await Promise.all([this.#stopped, ended]);
    if (this.#stopReason) throw new Error(this.#stopReason);
    if (ended) throw new Error(`it did not end within ${limitMs / 1000} seconds`);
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
