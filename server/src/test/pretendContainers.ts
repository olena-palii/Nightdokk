import { ExecutorFailedError, NodeTimeoutError, NodeUnavailableError } from '../core/errors.ts';
import type { EventPayloads } from '../core/events.ts';
import type { ContainerInfo, Executor, Executors } from '../core/executor.ts';
import type { Outcome } from './orders.ts';

type Pause = (label: string, arrives: () => void) => Promise<Outcome>;
type Fields = Partial<Omit<ContainerInfo, 'id' | 'session'>>;

export class PretendContainers {
  readonly calls: string[] = [];
  readonly all = new Map<string, ContainerInfo>();
  pause: Pause = () => Promise.resolve('works');
  blocked: EventPayloads['network_blocked'] | null = null;
  isAvailable = true;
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

  create(session: string): Promise<string> {
    return this.#call('create', () => this.add(session));
  }

  start(id: string): Promise<void> {
    return this.#call(`start ${id}`, () => this.#set(id, { running: true, started: true }));
  }

  executors(): Executors {
    const containers: Partial<Executor['containers']> = {
      list: () => this.#call('list', () => [...this.all.values()]),
      stop: (id) => this.#call(`stop ${id}`, () => this.#set(id, { running: false, exit_code: 137 })),
      discard: (id) => this.#call(`discard ${id}`, () => void this.all.delete(id)),
      releaseNetwork: (id) =>
        this.#call(`release ${id}`, () => {
          this.#set(id, { network_open: false });
          return this.blocked;
        }),
    };
    const node: Partial<Executor['node']> = { isAvailable: () => Promise.resolve(this.#answers()) };
    return { of: () => ({ containers, node }) as Executor };
  }

  #answers(): boolean {
    const answers = this.isAvailable && !this.#isGone;
    this.#isGone = false;
    return answers;
  }

  #set(id: string, fields: Fields): void {
    const found = this.all.get(id);
    if (found !== undefined) this.all.set(id, { ...found, ...fields });
  }

  async #call<T>(label: string, work: () => T): Promise<T> {
    this.calls.push(label);
    const outcome = await this.pause(label, work);
    if (!this.isAvailable) throw new NodeUnavailableError();
    if (outcome === 'refused') throw new ExecutorFailedError(`${label} failed`);
    if (outcome === 'gone') {
      this.#isGone = true;
      throw new NodeUnavailableError();
    }
    if (outcome === 'late') throw new NodeTimeoutError();
    const result = work();
    if (outcome === 'lost') throw new NodeTimeoutError();
    return result;
  }
}
