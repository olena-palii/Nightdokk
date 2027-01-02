import { performance } from 'node:perf_hooks';
import { setTimeout as wait } from 'node:timers/promises';
import { spawnWith } from '../../app/background.ts';
import { ExpectedError } from '../../core/errors.ts';
import { newId } from '../../core/ids.ts';
import { Lock } from '../../core/lock.ts';
import type { Log } from '../../core/log.ts';
import type { ClockPort } from '../../core/providers.ts';
import { later, type Time } from '../../core/time.ts';
import type { Device, NetworkAddress } from '../connected-devices/models.ts';
import { CONNECT_PATH, type DeviceRegistry } from '../connected-devices/registry.ts';
import type { SqliteRemoteAccessStore } from '../connected-devices/store.ts';
import { type HomeNetworkSite, SiteNotBuiltError, SiteUnavailableError } from '../network-site/site.ts';

export const LINK_LIFETIME_MS = 10 * 60_000;
const RETRY_MS = 10_000;
const BUILD_RETRY_MS = 300_000;
const CLEANUP_MS = 3_600_000;
const NOT_OPENED = 'Remote access could not be opened';
const STOPPING = 'Nightdokk is stopping';
const UNKNOWN_PROBLEM = 'Something went wrong. The log of Nightdokk says what';

export type Pause = (milliseconds: number, stopped: AbortSignal) => Promise<boolean>;

export const pauseFor: Pause = (milliseconds, stopped) => wait(milliseconds, true, { signal: stopped }).catch(() => false);

export class RemoteAccessOffError extends ExpectedError {
  override readonly name = 'RemoteAccessOffError';
  constructor() {
    super('Remote access is off');
  }
}

export interface DeviceLink {
  readonly device_id: string;
  readonly url: string;
  readonly expires_at: Time;
}

export interface ServiceParts {
  readonly registry: DeviceRegistry;
  readonly site: HomeNetworkSite;
  readonly store: Pick<SqliteRemoteAccessStore, 'address' | 'turnOn' | 'turnOff'>;
  readonly clock: ClockPort;
  readonly log: Log;
  readonly pause: Pause;
}

const retryAfter = (problem: unknown): number => (problem instanceof SiteNotBuiltError ? BUILD_RETRY_MS : RETRY_MS);

export class RemoteAccessService {
  readonly #parts: ServiceParts;
  readonly #changing = new Lock('other');
  #isStopping = false;
  #trying: AbortController | null = null;
  #address: NetworkAddress | null = null;
  #problem: string | null = null;

  constructor(parts: ServiceParts) {
    this.#parts = parts;
  }

  get enabled(): boolean {
    return this.#address !== null;
  }

  get available(): boolean {
    return this.enabled && this.#parts.site.isOpen && this.#problem === null;
  }

  get problem(): string | null {
    return this.enabled ? this.#problem : null;
  }

  start(): void {
    this.#address = this.#parts.store.address();
    if (this.#address === null) return;
    this.#parts.registry.restore();
    this.#tryAgainAfter(0);
  }

  async cleanUp(stopped: AbortSignal): Promise<void> {
    while (await this.#parts.pause(CLEANUP_MS, stopped)) this.#parts.registry.dropExpired();
  }

  async stop(waitMs: number): Promise<void> {
    const deadline = performance.now() + waitMs;
    this.#isStopping = true;
    await this.#changing.hold(async () => {
      this.#stopTrying();
      await this.#parts.site.close(Math.max(0, deadline - performance.now()));
    });
  }

  turnOn(): Promise<void> {
    return this.#change(() => this.#openNow());
  }

  turnOff(): Promise<void> {
    return this.#change(async () => {
      this.#parts.store.turnOff();
      this.#parts.registry.forgetInMemory();
      this.#address = null;
      await this.#parts.site.close();
    });
  }

  newLink(): Promise<DeviceLink> {
    const { registry, clock } = this.#parts;
    return this.#change(async () => {
      if (!this.enabled) throw new RemoteAccessOffError();
      await this.#openNow();
      if (this.#address === null) throw new RemoteAccessOffError();
      const { host, port } = this.#address;
      registry.forgetLinks();
      const device_id = newId();
      return {
        device_id,
        url: `http://${host}:${String(port)}${CONNECT_PATH}${registry.newLink(device_id)}`,
        expires_at: later(clock.now(), LINK_LIFETIME_MS),
      };
    });
  }

  unusedLink(): string | null {
    return this.#parts.registry.unusedLink();
  }

  devices(): readonly Device[] {
    return this.#parts.registry.devices();
  }

  remove(deviceId: string): void {
    this.#parts.registry.remove(deviceId);
  }

  removeAll(): void {
    this.#parts.registry.removeAll();
  }

  async #change<T>(work: () => Promise<T>): Promise<T> {
    if (this.#isStopping) throw new SiteUnavailableError(STOPPING);
    return this.#changing.hold(work);
  }

  #tryAgainAfter(milliseconds: number): void {
    this.#stopTrying();
    const trying = new AbortController();
    this.#trying = trying;
    spawnWith(this.#parts.log)(() => this.#reopen(milliseconds, trying.signal), NOT_OPENED);
  }

  #stopTrying(): void {
    this.#trying?.abort();
    this.#trying = null;
  }

  async #reopen(milliseconds: number, stopped: AbortSignal): Promise<void> {
    if (milliseconds > 0 && !(await this.#parts.pause(milliseconds, stopped))) return;
    for (;;) {
      const retry = await this.#changing.hold(() => this.#tryToReopen(stopped));
      if (retry === null || !(await this.#parts.pause(retry, stopped))) return;
    }
  }

  async #tryToReopen(stopped: AbortSignal): Promise<number | null> {
    if (stopped.aborted || !this.enabled) return null;
    try {
      await this.#open();
      return null;
    } catch (error) {
      if (!(error instanceof SiteUnavailableError)) this.#parts.log.error(NOT_OPENED, error);
      return retryAfter(error);
    }
  }

  async #openNow(): Promise<void> {
    try {
      await this.#open();
    } catch (error) {
      if (this.enabled) this.#tryAgainAfter(retryAfter(error));
      throw error;
    }
    this.#stopTrying();
  }

  async #open(): Promise<void> {
    try {
      await this.#parts.site.open(this.#address, (address) => this.#save(address));
    } catch (error) {
      this.#problem = error instanceof SiteUnavailableError ? error.message : UNKNOWN_PROBLEM;
      throw error;
    }
    this.#problem = null;
  }

  #save(address: NetworkAddress): void {
    if (address.host === this.#address?.host && address.port === this.#address.port) return;
    this.#parts.store.turnOn(address);
    this.#parts.registry.forgetInMemory();
    this.#address = address;
  }
}
