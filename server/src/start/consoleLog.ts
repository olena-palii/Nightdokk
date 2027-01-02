import type { Log } from '../core/log.ts';

export class ConsoleLog implements Log {
  readonly #now: () => Date;
  #isQuiet = false;

  constructor(now = (): Date => new Date()) {
    this.#now = now;
  }

  info(message: string): void {
    this.#write('INFO', message);
  }

  warning(message: string): void {
    this.#write('WARNING', message);
  }

  error(message: string, error: unknown): void {
    this.#write('ERROR', message, error);
  }

  beQuiet(): void {
    this.#isQuiet = true;
  }

  #write(level: string, message: string, ...details: unknown[]): void {
    if (!this.#isQuiet) console.error(`${this.#now().toISOString()} ${level} ${message}`, ...details);
  }
}
