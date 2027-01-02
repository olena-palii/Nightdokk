import { once } from 'node:events';
import { mkdir, rm } from 'node:fs/promises';
import { rmSync } from 'node:fs';
import { createConnection, createServer } from 'node:net';
import path from 'node:path';
import process from 'node:process';
import { text } from 'node:stream/consumers';
import type { LinkRequests } from './feature.ts';

export function whenStdinCloses(react: () => void): void {
  process.stdin.once('end', react);
  process.stdin.resume();
}

export class LinkSocket implements LinkRequests {
  readonly #path: string;

  constructor(file: string) {
    this.#path = file;
  }

  async ask(): Promise<string | null> {
    const client = createConnection(this.#path);
    try {
      await once(client, 'connect');
    } catch {
      return null;
    }
    return text(client);
  }

  async open(newLink: () => string): Promise<{ close(): void }> {
    const folder = path.dirname(this.#path);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- our own folder
    await mkdir(path.dirname(folder), { recursive: true });
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- our own folder
    await mkdir(folder, { recursive: true, mode: 0o700 });
    await rm(this.#path, { force: true });
    const server = createServer((client) => {
      client.on('error', () => client.destroy());
      client.end(newLink());
    });
    const listening = once(server, 'listening');
    server.listen(this.#path);
    await listening;
    return { close: () => void server.close() };
  }

  remove(): void {
    rmSync(this.#path, { force: true });
  }
}
