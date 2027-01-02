import { AsyncLocalStorage } from 'node:async_hooks';

const ORDER = { session: 0, log: 1 } as const;
export type LockKind = keyof typeof ORDER | 'other';

interface Holding {
  lock: Lock;
  isOver: boolean;
}

interface WaitOptions {
  signal?: AbortSignal;
}

const held = new AsyncLocalStorage<readonly Holding[]>();
const heldHere = (): readonly Holding[] => (held.getStore() ?? []).filter((each) => !each.isOver);

export class LockOrderError extends Error {
  override readonly name = 'LockOrderError';
}

function requireOrder(wanted: Lock): void {
  for (const { lock } of heldHere()) {
    if (lock === wanted) throw new LockOrderError(`This work holds the ${lock.kind} lock already`);
    if (lock.kind !== 'other' && wanted.kind !== 'other' && ORDER[lock.kind] >= ORDER[wanted.kind]) {
      throw new LockOrderError(`Work that holds a ${lock.kind} lock cannot take a ${wanted.kind} lock`);
    }
  }
}

export const inNewContext: <T>(work: () => T) => T = AsyncLocalStorage.snapshot();

export class Lock {
  readonly kind: LockKind;
  #isHeld = false;
  #waiting: (() => void)[] = [];

  constructor(kind: LockKind) {
    this.kind = kind;
  }

  get isHeld(): boolean {
    return this.#isHeld;
  }

  async hold<T>(work: () => T | Promise<T>, { signal }: WaitOptions = {}): Promise<T> {
    requireOrder(this);
    signal?.throwIfAborted();
    if (this.#isHeld) await this.#wait(signal);
    else this.#isHeld = true;
    if (signal?.aborted) {
      this.#passOn();
      signal.throwIfAborted();
    }
    return this.#run(work);
  }

  holdIfFree<T>(work: () => T | Promise<T>): Promise<T> | null {
    requireOrder(this);
    if (this.#isHeld) return null;
    this.#isHeld = true;
    return this.#run(work);
  }

  async #run<T>(work: () => T | Promise<T>): Promise<T> {
    const holding: Holding = { lock: this, isOver: false };
    try {
      return await held.run([...heldHere(), holding], work);
    } finally {
      holding.isOver = true;
      this.#passOn();
    }
  }

  #passOn(): void {
    const next = this.#waiting.shift();
    if (next === undefined) this.#isHeld = false;
    else next();
  }

  #wait(signal: AbortSignal | undefined): Promise<void> {
    return new Promise((resolve, reject) => {
      const enter = (): void => {
        signal?.removeEventListener('abort', leave);
        resolve();
      };
      const leave = (): void => {
        this.#waiting = this.#waiting.filter((each) => each !== enter);
        reject(signal?.reason as Error);
      };
      signal?.addEventListener('abort', leave, { once: true });
      this.#waiting.push(enter);
    });
  }
}

export class Locks {
  readonly #kind: LockKind;
  readonly #locks = new Map<string, { lock: Lock; users: number }>();

  constructor(kind: LockKind) {
    this.#kind = kind;
  }

  isHeld(key: string): boolean {
    return this.#locks.get(key)?.lock.isHeld ?? false;
  }

  hold<T>(key: string, work: () => T | Promise<T>, options?: WaitOptions): Promise<T> {
    return this.#using(key, (lock) => lock.hold(work, options));
  }

  holdIfFree<T>(key: string, work: () => T | Promise<T>): Promise<T> | null {
    const taken = this.#locks.get(key)?.lock;
    if (taken?.isHeld) return taken.holdIfFree(work);
    return this.hold(key, work);
  }

  async #using<T>(key: string, use: (lock: Lock) => Promise<T>): Promise<T> {
    const entry = this.#locks.get(key) ?? { lock: new Lock(this.#kind), users: 0 };
    this.#locks.set(key, entry);
    entry.users += 1;
    try {
      return await use(entry.lock);
    } finally {
      entry.users -= 1;
      if (entry.users === 0) this.#locks.delete(key);
    }
  }
}
