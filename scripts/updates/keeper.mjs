import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { endGroup } from '../process-groups.mjs';
import { gitIdsOf } from './git-ids.mjs';

const KEPT = 'NIGHTDOKK_KEPT';
const LIMITS = { serveMs: 4 * 60_000, stopMs: 90_000 };
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT'];
export const KEEPER_FILES = ['scripts/process-groups.mjs', 'scripts/updates/git-ids.mjs', 'scripts/updates/keeper.mjs'];

let isKept = false;

const nodeProgram = () => (existsSync(process.execPath) ? process.execPath : 'node');

const loaded = gitIdsOf(path.resolve(import.meta.dirname, '../..'), KEEPER_FILES);

export function canBeKept(folder) {
  return existsSync(path.join(folder, 'scripts/updates/keeper.mjs'));
}

export function takeKept() {
  const kept = process.env[KEPT];
  delete process.env[KEPT];
  isKept = Boolean(kept && process.connected);
  return isKept ? { ...JSON.parse(kept), isThere: () => process.connected } : null;
}

export function tellKeeper(message) {
  return new Promise((resolve) => {
    if (isKept && process.connected) process.send(message, () => resolve());
    else resolve();
  });
}

export class Keeper {
  #child = null;
  #env;
  #limits;
  #startedAt = new Date().toISOString();
  #stopping = false;

  constructor({ env, limits = {} }) {
    this.#env = env;
    this.#limits = { ...LIMITS, ...limits };
  }

  async run(folder, options = []) {
    for (const signal of SIGNALS) process.on(signal, () => this.#stop(signal));
    let start = { folder };
    let args = options;
    while (true) {
      const { allEnded, code, next, serves, reason } = await this.#runScripts(start, args);
      if (this.#stopping) return code ?? 0;
      if (!allEnded) {
        console.error('A program that the start scripts left behind does not end, so Nightdokk stops');
        return code || 1;
      }
      if (next) start = next;
      else if (!serves && start.back) start = this.#before(start, reason);
      else return code ?? 1;
      args = [];
    }
  }

  #before(start, reason) {
    const problem = `The start scripts of the new version ${reason}`;
    console.error(`${problem}, so the version before it starts again`);
    return { ...start, folder: start.back, back: null, problem };
  }

  #stop(signal) {
    this.#stopping = true;
    this.#child?.kill(signal);
    setTimeout(() => this.#child?.kill('SIGKILL'), this.#limits.stopMs);
  }

  async #runScripts(start, args) {
    const kept = JSON.stringify({ files: loaded, startedAt: this.#startedAt, start });
    const child = spawn(nodeProgram(), [path.join(start.folder, 'scripts/run.mjs'), 'start', ...args], {
      cwd: start.folder,
      env: { ...this.#env, [KEPT]: kept },
      stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
    });
    this.#child = child;
    const groups = new Set();
    const ended = { code: null, next: null, serves: false, reason: null };
    const late = start.back ? this.#endLate(child, ended) : null;
    child.on('message', ({ launched, gone, serves, next }) => {
      if (launched) groups.add(launched);
      if (gone) groups.delete(gone);
      if (next) ended.next = next;
      if (serves) ended.serves = true;
      if (serves) clearTimeout(late);
    });
    const [code, signal] = await new Promise((resolve) => {
      child.once('error', (error) => {
        ended.reason = `could not be started: ${error.message}`;
        if (child.pid === undefined) resolve([1, null]);
      });
      child.once('close', (...how) => resolve(how));
    });
    clearTimeout(late);
    this.#child = null;
    const left = await Promise.all([...groups].map((leader) => endGroup(leader, this.#limits.stopMs)));
    return { ...ended, allEnded: left.every(Boolean), code, reason: ended.reason ?? `ended with ${code ?? signal}` };
  }

  #endLate(child, ended) {
    return setTimeout(() => {
      ended.reason = `did not start within ${this.#limits.serveMs / 1000} seconds`;
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), this.#limits.stopMs).unref();
    }, this.#limits.serveMs);
  }
}
