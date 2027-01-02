import { AsyncLocalStorage, AsyncResource } from 'node:async_hooks';
import { setImmediate } from 'node:timers/promises';
import { inNewContext } from '../core/lock.ts';
import type { Outcome } from './orders.ts';

const MOST_STEPS = 1000;

export interface Call {
  readonly call: string;
  readonly number: number;
}

export interface Failure extends Call {
  readonly outcome: Outcome;
}

export interface Plan {
  readonly switches?: readonly number[];
  readonly failures?: readonly Failure[];
  readonly stopAt?: number | null;
}

export interface TimedWait {
  readonly isLate: () => boolean;
  readonly giveUp: () => void;
}

interface Waiting {
  readonly label: string;
  readonly isReady: () => boolean;
  readonly go: () => void;
}

export interface Worker {
  readonly name: string;
  waits: Waiting | null;
  isDone: boolean;
  failures: number;
  error: unknown;
}

class NightdokkStoppedError extends Error {}

export class DatabaseIsLockedError extends Error {}

export class Turns {
  readonly trace: string[] = [];
  readonly calls: Call[] = [];
  steps = 0;
  moments = 0;
  hasStopped = false;
  readonly #me = new AsyncLocalStorage<Worker>();
  readonly #plan: Plan;
  readonly #newWaits = new Set<TimedWait>();
  readonly #counted = new Map<string, number>();
  #order: Worker[] = [];
  #current: Worker | null = null;

  constructor(plan: Plan = {}) {
    this.#plan = plan;
  }

  add(name: string, work: () => Promise<unknown>, { isNext = false } = {}): Worker {
    const worker: Worker = { name, waits: null, isDone: false, failures: 0, error: null };
    const place = isNext && this.#current !== null ? this.#order.indexOf(this.#current) + 1 : this.#order.length;
    this.#order.splice(place, 0, worker);
    const run = async (): Promise<void> => {
      let error: unknown = null;
      try {
        await this.pause('begins');
        await work();
      } catch (thrown) {
        error = thrown;
      }
      if (!this.hasStopped) Object.assign(worker, { isDone: true, error });
    };
    void inNewContext(() => this.#me.run(worker, run));
    return worker;
  }

  async pause(label: string, isReady = (): boolean => true): Promise<void> {
    const me = this.#me.getStore();
    if (me === undefined) return;
    await new Promise<void>((go) => {
      if (!this.hasStopped) me.waits = { label, isReady, go };
    });
  }

  async call(label: string): Promise<Outcome> {
    await this.pause(label);
    return this.outcomeOf(label);
  }

  outcomeOf(call: string): Outcome {
    const me = this.#me.getStore();
    if (me === undefined) return 'works';
    const number = (this.#counted.get(call) ?? 0) + 1;
    this.#counted.set(call, number);
    this.calls.push({ call, number });
    const outcome = this.#plan.failures?.find((each) => each.call === call && each.number === number)?.outcome ?? 'works';
    if (outcome !== 'works') {
      me.failures += 1;
      this.trace.push(`${me.name}: ${call}: ${outcome}`);
    }
    return outcome;
  }

  startWaiting(giveUp: () => void): TimedWait {
    const wait = { isLate: AsyncResource.bind(() => this.outcomeOf('wait') !== 'works'), giveUp };
    this.#newWaits.add(wait);
    return wait;
  }

  endWaiting(wait: TimedWait): void {
    this.#newWaits.delete(wait);
  }

  write(call: string): void {
    if (this.#me.getStore() === undefined) return;
    if (this.hasStopped || this.#stopsNow(call)) throw new NightdokkStoppedError();
    if (this.outcomeOf(call) !== 'works') throw new DatabaseIsLockedError();
  }

  async run(afterStep: (stepped: Worker) => void): Promise<void> {
    for (;;) {
      await setImmediate();
      const open = this.#order.filter(({ isDone }) => !isDone);
      if (open.length === 0) return;
      const next = open.find(({ waits }) => waits?.isReady());
      if (next === undefined) throw new Error(`All wait for ever: ${open.map(({ name }) => name).join(', ')}`);
      if (this.steps === MOST_STEPS) throw new Error(`Still busy after ${String(MOST_STEPS)} steps`);
      await this.#step(next);
      if (this.hasStopped) return;
      afterStep(next);
    }
  }

  async #step(worker: Worker): Promise<void> {
    const { waits } = worker;
    if (waits === null || this.#stopsNow(waits.label)) return;
    this.steps += 1;
    this.trace.push(`${worker.name}: ${waits.label}`);
    worker.waits = null;
    this.#current = worker;
    waits.go();
    await setImmediate();
    for (const wait of this.#newWaits) if (wait.isLate()) wait.giveUp();
    this.#newWaits.clear();
    await setImmediate();
    if (this.#plan.switches?.includes(this.steps)) this.#order = [...this.#order.filter((each) => each !== worker), worker];
  }

  #stopsNow(label: string): boolean {
    this.moments += 1;
    if (this.moments !== this.#plan.stopAt) return false;
    this.trace.push(`Nightdokk stops before: ${label}`);
    this.hasStopped = true;
    return true;
  }
}
