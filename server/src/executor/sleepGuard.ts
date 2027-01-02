import { type ChildProcess, spawn } from 'node:child_process';
import process from 'node:process';
import type { Log } from '../core/log.ts';

const CAFFEINATE = '/usr/bin/caffeinate';

export class SleepGuard {
  readonly #platform: string;
  readonly #log: Log;
  #holder: ChildProcess | null = null;
  #isReported = false;

  constructor(platform: string, log: Log) {
    this.#platform = platform;
    this.#log = log;
  }

  hold(isAwake: boolean): void {
    if (!isAwake) this.#release();
    else if (this.#platform === 'darwin' && !this.#holds()) this.#take();
  }

  #holds(): boolean {
    return this.#holder !== null && this.#holder.exitCode === null && this.#holder.signalCode === null;
  }

  #take(): void {
    try {
      const holder = spawn(CAFFEINATE, ['-i', '-w', String(process.pid)], { stdio: ['ignore', 'inherit', 'inherit'] });
      if (holder.pid !== undefined) this.#holder = holder;
      holder.once('spawn', () => {
        this.#isReported = false;
      });
      holder.on('error', (error) => {
        if (this.#holder === holder) this.#holder = null;
        this.#report(error);
      });
      holder.unref();
    } catch (error) {
      this.#report(error);
    }
  }

  #report(error: unknown): void {
    if (!this.#isReported) this.#log.error('The computer may fall asleep while agents work', error);
    this.#isReported = true;
  }

  #release(): void {
    this.#holder?.kill('SIGKILL');
    this.#holder = null;
  }
}
