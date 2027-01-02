import fc from 'fast-check';
import { expect, it } from 'vitest';
import { DAY_MS, newLog, pretendClock } from '../../test/devices.ts';
import { emptyDatabase } from '../../test/storedSession.ts';
import { DeviceRegistry, type DeviceStore, type KnownDevice } from './registry.ts';
import { SqliteRemoteAccessStore } from './store.ts';

it('a made up secret opens nothing', () => {
  const registry = new DeviceRegistry({ clock: pretendClock() });
  registry.newLink();
  fc.assert(
    fc.property(fc.string({ unit: 'binary' }), (secret) => {
      expect(registry.linkWorks(secret)).toBe(false);
      expect(registry.redeem(secret, 'iPad')).toBeNull();
      expect(registry.recognise(secret)).toBeNull();
    }),
  );
});

it('a link works until its lifetime passes', () => {
  fc.assert(
    fc.property(fc.integer({ min: 1, max: 600 }), fc.integer({ min: 0, max: 1200 }), (lifetime, waited) => {
      const clock = pretendClock();
      const registry = new DeviceRegistry({ clock, linkLifetimeMs: lifetime * 1000 });
      const code = registry.newLink();
      clock.passedMs = waited * 1000;
      expect(registry.linkWorks(code)).toBe(waited < lifetime);
      expect(registry.redeem(code, 'iPad') !== null).toBe(waited < lifetime);
    }),
  );
});

class DiskError extends Error {}

function onAFullDisk(store: SqliteRemoteAccessStore) {
  const disk = { isFull: false };
  const write = (work: () => void): void => {
    if (disk.isFull) throw new DiskError();
    work();
  };
  const failing: DeviceStore = {
    devices: () => store.devices(),
    add: (digest, device) => write(() => store.add(digest, device)),
    remove: (id) => write(() => store.remove(id)),
    removeAll: () => write(() => store.removeAll()),
    dropExpired: (digests) => !disk.isFull && store.dropExpired(digests),
    noteSeen: (digest, at) => (disk.isFull ? undefined : store.noteSeen(digest, at)),
  };
  const turnOn = (): void => write(() => store.turnOn({ host: '192.168.1.20', port: 5180 }));
  return { disk, failing, turnOn };
}

interface Action {
  readonly kind: string;
  readonly pick?: number;
  readonly days?: number;
}

const pick = fc.nat({ max: 5 });
const action: fc.Arbitrary<Action> = fc.oneof(
  fc.record({ kind: fc.constantFrom('link', 'remove all', 'restart', 'new address') }),
  fc.record({ kind: fc.constantFrom('connect', 'remove'), pick }),
  fc.record({ kind: fc.constant('wait'), days: fc.integer({ min: 1, max: 40 }) }),
);
const steps = fc.array(fc.record({ action, isDiskFull: fc.boolean() }), { maxLength: 25, size: '+1' });

class World {
  readonly clock = pretendClock();
  readonly disk: { isFull: boolean };
  readonly #store: DeviceStore | null;
  readonly #turnOn: () => void;
  registry: DeviceRegistry;
  links: string[] = [];
  readonly used: string[] = [];
  readonly tokens: string[] = [];
  readonly allowed = new Map<string, number>();

  constructor(store: SqliteRemoteAccessStore | null) {
    if (store === null) {
      this.disk = { isFull: false };
      this.#store = null;
      this.#turnOn = () => undefined;
    } else {
      const { disk, failing, turnOn } = onAFullDisk(store);
      turnOn();
      this.disk = disk;
      this.#store = failing;
      this.#turnOn = turnOn;
    }
    this.registry = this.started();
  }

  started(): DeviceRegistry {
    const registry = new DeviceRegistry({ clock: this.clock, ...(this.#store && { store: this.#store }) });
    registry.restore();
    return registry;
  }

  get isSaved(): boolean {
    return this.#store !== null;
  }

  act({ kind, pick = 0, days = 0 }: Action): void {
    const acts: Partial<Record<string, () => void>> = {
      link: () => this.links.push(this.registry.newLink()),
      wait: () => (this.clock.passedMs += days * DAY_MS),
      connect: () => this.#connect(this.links[pick % this.links.length]),
      remove: () => this.#remove([...this.allowed.keys()][pick % this.allowed.size]),
      'remove all': () => this.#removeAll(),
      'new address': () => this.#moveTo(),
      restart: () => {
        this.registry = this.started();
        this.links = [];
      },
    };
    acts[kind]?.();
  }

  #moveTo(): void {
    const gone = this.#known();
    this.#turnOn();
    this.registry.forgetInMemory();
    expect(gone.every(({ removed }) => removed.aborted)).toBe(true);
    expect(this.registry.unusedLink()).toBeNull();
    this.links = [];
    this.allowed.clear();
  }

  #known(): KnownDevice[] {
    return this.tokens.map((token) => this.registry.recognise(token)).filter((device) => device !== null);
  }

  #connect(code: string | undefined): void {
    if (code === undefined) return;
    const given = this.registry.redeem(code, 'iPad');
    if (given === null) throw new Error('A working link connected nothing');
    this.links = this.links.filter((link) => link !== code);
    this.used.push(code);
    this.tokens.push(given);
    this.allowed.set(given, this.clock.passedMs + 30 * DAY_MS);
  }

  #remove(token: string | undefined): void {
    const device = token === undefined ? null : this.registry.recognise(token);
    if (token === undefined || device === null) return;
    this.registry.remove(device.id);
    expect(device.removed.aborted).toBe(true);
    this.allowed.delete(token);
  }

  #removeAll(): void {
    const gone = this.#known();
    this.registry.removeAll();
    expect(gone.every(({ removed }) => removed.aborted)).toBe(true);
    this.allowed.clear();
  }

  check(registry: DeviceRegistry): void {
    const isAllowed = (token: string): boolean => this.clock.passedMs < (this.allowed.get(token) ?? 0);
    expect(this.tokens.map((token) => registry.recognise(token) !== null)).toEqual(this.tokens.map(isAllowed));
    expect(registry.devices()).toHaveLength(this.tokens.filter(isAllowed).length);
  }
}

function tryEverything(newWorld: () => World): void {
  fc.assert(
    fc.property(steps, (wanted) => {
      const world = newWorld();
      for (const { action, isDiskFull } of wanted) {
        if (action.kind === 'restart' && !world.isSaved) continue;
        world.disk.isFull = isDiskFull;
        try {
          world.act(action);
        } catch (error) {
          if (!(error instanceof DiskError)) throw error;
        }
        world.check(world.registry);
        if (world.isSaved) world.check(world.started());
        expect(world.links.every((code) => world.registry.linkWorks(code))).toBe(true);
        expect(world.used.some((code) => world.registry.linkWorks(code))).toBe(false);
        expect(world.used.some((code) => world.registry.redeem(code, 'iPad') !== null)).toBe(false);
        expect([...world.links, ...world.used].some((code) => world.registry.recognise(code) !== null)).toBe(false);
        expect(world.tokens.some((token) => world.registry.linkWorks(token))).toBe(false);
      }
    }),
  );
}

it('a device gets in exactly until it is removed or expires, also after a restart and when a write fails', () => {
  const store = new SqliteRemoteAccessStore(emptyDatabase(), newLog());
  tryEverything(() => new World(store));
});

it('the same holds for devices that are kept only in memory', () => tryEverything(() => new World(null)));
