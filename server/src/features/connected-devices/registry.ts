import { createHash, randomBytes } from 'node:crypto';
import { newId } from '../../core/ids.ts';
import type { ClockPort } from '../../core/providers.ts';
import { later, millisecondsBetween, type Time } from '../../core/time.ts';
import type { Device } from './models.ts';

const HOUR_MS = 3_600_000;
export const CONNECT_PATH = '/connect/';
export const DEVICE_LIFETIME_MS = 30 * 24 * HOUR_MS;
const SEEN_SAVED_EVERY_MS = 5 * 60_000;
const SECRET_BYTES = 32;

export interface DeviceStore {
  devices(): ReadonlyMap<string, Device>;
  add(tokenDigest: string, device: Device): void;
  remove(deviceId: string): void;
  removeAll(): void;
  dropExpired(tokenDigests: readonly string[]): boolean;
  noteSeen(tokenDigest: string, at: Time): void;
}

const MEMORY_ONLY: DeviceStore = {
  devices: () => new Map(),
  add: () => undefined,
  remove: () => undefined,
  removeAll: () => undefined,
  dropExpired: () => true,
  noteSeen: () => undefined,
};

interface Link {
  readonly deviceId: string;
  readonly madeAt: Time;
}

export interface KnownDevice extends Device {
  readonly removed: AbortSignal;
}

interface Entry {
  readonly device: Device;
  readonly removal: AbortController;
}

const newSecret = (): string => randomBytes(SECRET_BYTES).toString('base64url');

const digestOf = (secret: string): string => createHash('sha256').update(secret).digest('hex');

export interface RegistryParts {
  readonly clock: ClockPort;
  readonly linkLifetimeMs?: number;
  readonly store?: DeviceStore;
}

export class DeviceRegistry {
  readonly #clock: ClockPort;
  readonly #linkLifetimeMs: number;
  readonly #store: DeviceStore;
  readonly #links = new Map<string, Link>();
  readonly #devices = new Map<string, Entry>();

  constructor({ clock, linkLifetimeMs = Infinity, store = MEMORY_ONLY }: RegistryParts) {
    this.#clock = clock;
    this.#linkLifetimeMs = linkLifetimeMs;
    this.#store = store;
  }

  restore(): void {
    const saved = this.#store.devices();
    this.#devices.clear();
    for (const [digest, device] of saved) this.#devices.set(digest, { device, removal: new AbortController() });
    this.dropExpired();
  }

  newLink(deviceId: string = newId()): string {
    for (const [digest, link] of this.#links) if (!this.#isFresh(link)) this.#links.delete(digest);
    const code = newSecret();
    this.#links.set(digestOf(code), { deviceId, madeAt: this.#clock.now() });
    return code;
  }

  linkWorks(code: string): boolean {
    return this.#workingLink(digestOf(code)) !== null;
  }

  redeem(code: string, name: string): string | null {
    const used = digestOf(code);
    const link = this.#workingLink(used);
    if (link === null) return null;
    const token = newSecret();
    const digest = digestOf(token);
    const now = this.#clock.now();
    const device: Device = {
      id: link.deviceId,
      name,
      connected_at: now,
      last_seen_at: now,
      expires_at: later(now, DEVICE_LIFETIME_MS),
      seen_saved_at: now,
    };
    this.#store.add(digest, device);
    this.#links.delete(used);
    this.#devices.set(digest, { device, removal: new AbortController() });
    return token;
  }

  recognise(token: string): KnownDevice | null {
    const digest = digestOf(token);
    const entry = this.#devices.get(digest);
    const now = this.#clock.now();
    if (entry === undefined || now >= entry.device.expires_at) return null;
    const { device, removal } = entry;
    const isSaved = millisecondsBetween(device.seen_saved_at, now) >= SEEN_SAVED_EVERY_MS;
    if (isSaved) this.#store.noteSeen(digest, now);
    const seen = { ...device, last_seen_at: now, seen_saved_at: isSaved ? now : device.seen_saved_at };
    this.#devices.set(digest, { device: seen, removal });
    return { ...device, removed: removal.signal };
  }

  devices(): readonly Device[] {
    this.dropExpired();
    const now = this.#clock.now();
    return [...this.#devices.values()].map(({ device }) => device).filter(({ expires_at }) => now < expires_at);
  }

  dropExpired(): void {
    const now = this.#clock.now();
    const expired = [...this.#devices].filter(([, { device }]) => now >= device.expires_at).map(([digest]) => digest);
    if (expired.length > 0 && this.#store.dropExpired(expired)) for (const digest of expired) this.#devices.delete(digest);
  }

  unusedLink(): string | null {
    const [link] = this.#links.values();
    return link?.deviceId ?? null;
  }

  forgetLinks(): void {
    this.#links.clear();
  }

  forgetInMemory(): void {
    this.forgetLinks();
    this.#letAllGo();
  }

  remove(deviceId: string): void {
    this.#store.remove(deviceId);
    for (const [digest, { device, removal }] of [...this.#devices]) {
      if (device.id !== deviceId) continue;
      this.#devices.delete(digest);
      removal.abort();
    }
  }

  removeAll(): void {
    this.#store.removeAll();
    this.#letAllGo();
  }

  whenGone({ expires_at, removed }: KnownDevice, cut: () => void): () => void {
    let timer: NodeJS.Timeout | undefined;
    const forget = (): void => {
      clearTimeout(timer);
      removed.removeEventListener('abort', gone);
    };
    const gone = (): void => {
      forget();
      cut();
    };
    const look = (): void => {
      const left = millisecondsBetween(this.#clock.now(), expires_at);
      if (removed.aborted || left <= 0) gone();
      else timer = setTimeout(look, Math.min(left, HOUR_MS));
    };
    removed.addEventListener('abort', gone);
    look();
    return forget;
  }

  #isFresh(link: Link): boolean {
    return millisecondsBetween(link.madeAt, this.#clock.now()) < this.#linkLifetimeMs;
  }

  #workingLink(digest: string): Link | null {
    const link = this.#links.get(digest);
    return link !== undefined && this.#isFresh(link) ? link : null;
  }

  #letAllGo(): void {
    const all = [...this.#devices.values()];
    this.#devices.clear();
    for (const { removal } of all) removal.abort();
  }
}
