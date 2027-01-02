import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ExpectedError } from '../../core/errors.ts';
import type { Log } from '../../core/log.ts';
import type { NetworkAddress } from '../connected-devices/models.ts';
import type { DeviceRegistry } from '../connected-devices/registry.ts';
import { CLOSE_MS, type Door, openDoor } from '../device-gate/door.ts';
import type { GateParts } from '../device-gate/gate.ts';
import { pagesIn, requireFolder } from './pages.ts';

const ENDS = 'you disconnect it or turn remote access off';

export class SiteUnavailableError extends ExpectedError {
  override readonly name: string = 'SiteUnavailableError';
}

export class SiteNotBuiltError extends SiteUnavailableError {
  override readonly name = 'SiteNotBuiltError';
}

export interface HomeNetwork {
  readonly homeAddress: () => string | Promise<string>;
  readonly buildSite: (folder: string) => Promise<string | null>;
  readonly builtSite: string | null;
  readonly newerPages: () => string | null | Promise<string | null>;
  readonly usualPort: number;
}

export interface SiteParts {
  readonly api: () => GateParts['site'];
  readonly registry: DeviceRegistry;
  readonly network: HomeNetwork;
  readonly log: Log;
}

const portTaken = (port: number): string =>
  `Another program uses port ${String(port)}, which your devices know. ` + 'Close it, or turn remote access off and on to get another port';

const isSystemError = (error: unknown): error is NodeJS.ErrnoException => error instanceof Error && 'syscall' in error;

async function listenOn(host: string, kept: NetworkAddress | null, usualPort: number): Promise<Door> {
  const known = kept?.host === host ? kept.port : null;
  try {
    return known === null ? await openDoor(host, usualPort).catch(() => openDoor(host, 0)) : await openDoor(host, known);
  } catch (error) {
    if (!isSystemError(error)) throw error;
    const isTaken = known !== null && error.code === 'EADDRINUSE';
    throw new SiteUnavailableError(isTaken ? portTaken(known) : `Cannot listen on ${host}: ${error.message}`, { cause: error });
  }
}

export class HomeNetworkSite {
  readonly #parts: SiteParts;
  #listening: { readonly host: string; readonly door: Door } | null = null;
  #built: string | null = null;

  constructor(parts: SiteParts) {
    this.#parts = parts;
  }

  get isOpen(): boolean {
    return this.#listening !== null;
  }

  async open(kept: NetworkAddress | null, save: (address: NetworkAddress) => void): Promise<void> {
    await this.#homeAddress();
    await this.#buildMissing();
    const host = await this.#homeAddress();
    const previous = this.#listening;
    if (previous?.host === host) return;
    const { builtSite, usualPort } = this.#parts.network;
    if (builtSite !== null) requireFolder(builtSite);
    const door = await listenOn(host, kept, usualPort);
    try {
      save({ host, port: door.port });
    } catch (error) {
      await door.close(0);
      throw error;
    }
    this.#letIn(door);
    this.#listening = { host, door };
    await previous?.door.close(CLOSE_MS);
  }

  async close(waitMs = CLOSE_MS): Promise<void> {
    const listening = this.#listening;
    this.#listening = null;
    await listening?.door.close(waitMs);
    const built = this.#built;
    this.#built = null;
    if (built !== null) await rm(built, { recursive: true, force: true });
  }

  #letIn(door: Door): void {
    const { api, registry, log } = this.#parts;
    const pages = pagesIn(() => this.#folders());
    const site: GateParts['site'] = {
      fetch: (request, env) => (new URL(request.url).pathname.startsWith('/api/') ? api().fetch(request, env) : pages(request)),
    };
    door.letIn({ site, registry, cookie: `nightdokk-${String(door.port)}`, ends: ENDS, log });
  }

  async #folders(): Promise<readonly string[]> {
    const { newerPages, builtSite } = this.#parts.network;
    return [await newerPages(), builtSite ?? this.#built].filter((folder) => folder !== null);
  }

  async #homeAddress(): Promise<string> {
    try {
      return await this.#parts.network.homeAddress();
    } catch (error) {
      if (!(error instanceof ExpectedError)) throw error;
      throw new SiteUnavailableError(error.message, { cause: error });
    }
  }

  async #buildMissing(): Promise<void> {
    const { builtSite, buildSite } = this.#parts.network;
    const lost = this.#built;
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- our own folder
    if (builtSite !== null || (lost !== null && existsSync(path.join(lost, 'index.html')))) return;
    const folder = await mkdtemp(path.join(tmpdir(), 'nightdokk-site-'));
    try {
      const problem = await buildSite(folder);
      if (problem !== null) throw new SiteNotBuiltError(problem);
    } catch (error) {
      await rm(folder, { recursive: true, force: true });
      throw error;
    }
    this.#built = folder;
    if (lost !== null) await rm(lost, { recursive: true, force: true });
  }
}
