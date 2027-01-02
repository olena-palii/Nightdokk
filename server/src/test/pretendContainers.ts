import { ExecutorFailedError, ExpectedError, NodeTimeoutError, NodeUnavailableError } from '../core/errors.ts';
import type { EventPayloads } from '../core/events.ts';
import { type ContainerInfo, type ContainerOrder, type Executor, type Executors, NoSuchContainerError } from '../core/executor.ts';
import type { Outcome } from './orders.ts';

type Pause = (label: string, arrives: () => void) => Promise<Outcome>;
type Fields = Partial<Omit<ContainerInfo, 'id' | 'session'>>;

function unheard(work: () => unknown): void {
  try {
    work();
  } catch (error) {
    if (!(error instanceof ExpectedError)) throw error;
  }
}

export class PretendContainers {
  readonly calls: string[] = [];
  readonly orders: ContainerOrder[] = [];
  readonly all = new Map<string, ContainerInfo>();
  pause: Pause = () => Promise.resolve('works');
  blocked: EventPayloads['network_blocked'] | null = null;
  isAvailable = true;
  isThere: () => boolean = () => true;
  networksRemoved = 0;
  networksProblem: Error | null = null;
  onNetworks: () => void = () => undefined;
  readonly starts = new Map<string, number>();
  #created = 0;
  #isGone = false;

  add(session: string, fields: Fields = {}): string {
    this.#created += 1;
    const id = `c${String(this.#created)}`;
    const fresh = { attempt: null, running: false, started: false, network_open: true, exit_code: null };
    this.all.set(id, { id, session, ...fresh, ...fields });
    return id;
  }

  running(session: string): string[] {
    return [...this.all.values()].filter((each) => each.running && each.session === session).map(({ id }) => id);
  }

  executors(): Executors {
    const containers: Partial<Executor['containers']> = {
      create: (order) =>
        this.call('create', () => {
          this.orders.push(order);
          return this.add(order.owner.id, { attempt: order.attempt });
        }),
      start: (id) => this.call(`start ${id}`, () => this.#start(id)),
      list: () => this.call('list', () => [...this.all.values()]),
      stop: (id) => this.call(`stop ${id}`, () => this.set(id, { running: false, exit_code: 137 })),
      discard: (id) => this.call(`discard ${id}`, () => void this.all.delete(id)),
      remove: (id) => this.call(`remove ${id}`, () => void this.all.delete(id)),
      removeAbandonedNetworks: () => {
        this.networksRemoved += 1;
        this.onNetworks();
        return this.networksProblem === null ? Promise.resolve() : Promise.reject(this.networksProblem);
      },
      releaseNetwork: (id) =>
        this.call(`release ${id}`, () => {
          this.set(id, { network_open: false });
          return this.blocked;
        }),
    };
    const node: Partial<Executor['node']> = { isAvailable: () => Promise.resolve(this.#answers()) };
    return { of: () => ({ containers, node }) as Executor };
  }

  #answers(): boolean {
    const answers = this.isAvailable && !this.#isGone && this.isThere();
    this.#isGone = false;
    return answers;
  }

  #start(id: string): void {
    if (!this.all.has(id)) throw new NoSuchContainerError(id);
    this.starts.set(id, (this.starts.get(id) ?? 0) + 1);
    this.set(id, { running: true, started: true });
  }

  set(id: string, fields: Fields): void {
    const found = this.all.get(id);
    if (found !== undefined) this.all.set(id, { ...found, ...fields });
  }

  async call<T>(label: string, work: () => T): Promise<T> {
    this.calls.push(label);
    const outcome = await this.pause(label, () => unheard(work));
    if (!this.isAvailable) throw new NodeUnavailableError();
    if (outcome === 'refused') throw new ExecutorFailedError(`${label} failed`);
    if (outcome === 'gone') {
      this.#isGone = true;
      throw new NodeUnavailableError();
    }
    if (outcome === 'late') throw new NodeTimeoutError();
    const result = work();
    if (outcome === 'lost') throw new NodeTimeoutError();
    if (outcome === 'cut off') throw new NodeUnavailableError();
    if (outcome === 'done but refused') throw new ExecutorFailedError(`${label} failed`);
    return result;
  }
}
