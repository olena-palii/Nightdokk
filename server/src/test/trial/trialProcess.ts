import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { appendFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { createInterface } from 'node:readline';
import type { GuardedPodman } from './guardedPodman.ts';

const PROGRAM = path.join(import.meta.dirname, 'trialServer.ts');
const ADDRESS = /Nightdokk serves on (http:\S+)/;

interface ServerPlaces {
  readonly data: string;
  readonly home: string;
  readonly logFile: string;
  readonly stopSeconds: number;
  readonly podman: GuardedPodman;
}

export class ServerProcess {
  readonly #places: ServerPlaces;
  readonly #complaints = new Map<string, number>();
  #child: ChildProcess | null = null;
  #ended: Promise<unknown> = Promise.resolve();
  #address: string | null = null;
  #isClosed = false;

  constructor(places: ServerPlaces) {
    this.#places = places;
  }

  get isUp(): boolean {
    return this.#address !== null;
  }

  get complaints(): readonly string[] {
    return [...this.#complaints].map(([text, count]) => `${String(count)} times: ${text}`);
  }

  async start(): Promise<void> {
    if (this.#isClosed) throw new Error('The trial is over, so the server does not start again');
    const { data, home, logFile, stopSeconds, podman } = this.#places;
    const env = { ...process.env, PATH: `${podman.folder}${path.delimiter}${process.env['PATH'] ?? ''}` };
    const child = spawn(process.execPath, [PROGRAM, data, home, String(stopSeconds)], {
      env,
      detached: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    this.#child = child;
    this.#ended = once(child, 'exit').then(() => {
      this.#address = null;
    });
    const listening = Promise.withResolvers<string>();
    createInterface(child.stderr).on('line', (line) => {
      appendFileSync(logFile, `${line}\n`);
      this.#noteComplaint(line);
      const address = ADDRESS.exec(line)?.[1];
      if (address !== undefined) listening.resolve(address);
    });
    const tooEarly = this.#ended.then(() => Promise.reject(new Error(`The server ended before it answered. Its log is ${logFile}`)));
    this.#address = await Promise.race([listening.promise, tooEarly]);
  }

  async kill(signal: NodeJS.Signals): Promise<number | null> {
    this.#address = null;
    this.#child?.kill(signal);
    await this.#ended;
    return this.#child?.exitCode ?? null;
  }

  async close(): Promise<void> {
    this.#isClosed = true;
    await this.kill('SIGKILL');
  }

  async ask<T>(method: string, url: string, body?: unknown): Promise<T> {
    if (this.#address === null) throw new Error('The server does not run');
    const sent = body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
    const answer = await fetch(`${this.#address}${url}`, { method, ...sent, signal: AbortSignal.timeout(30_000) });
    const text = await answer.text();
    if (!answer.ok) throw new Error(`${method} ${url} was answered with ${String(answer.status)}: ${text}`);
    return JSON.parse(text) as T;
  }

  #noteComplaint(line: string): void {
    const text = /^\S+ (?:WARNING|ERROR) (.*)$/.exec(line)?.[1]?.replaceAll(/[\da-f]{8}-[\da-f-]{27}|[\da-f]{64}/g, '…');
    if (text !== undefined) this.#complaints.set(text, (this.#complaints.get(text) ?? 0) + 1);
  }
}
