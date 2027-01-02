import type { ContainerInfo, ContainerOrder, ContainerPort, LogRequest, NodePort } from '../../core/executor.ts';
import { ExecutorFailedError } from '../../core/errors.ts';
import { NoSuchContainerError } from '../../core/executor.ts';
import type { PretendRequests } from './pretendRequests.ts';

const STOPPED = 137;

interface Container {
  info: ContainerInfo;
  readonly order: ContainerOrder;
  readonly said: string[];
}

const exited = (info: ContainerInfo, code: number): ContainerInfo => (info.running ? { ...info, running: false, exit_code: code } : info);

export class PretendContainers {
  readonly #requests: PretendRequests;
  readonly #containers = new Map<string, Container>();
  #created = 0;

  constructor(requests: PretendRequests) {
    this.#requests = requests;
  }

  running(id: string): Container {
    const found = this.#containers.get(id);
    if (!found?.info.running) throw new Error(`${id} does not run, so it can say and do nothing`);
    return found;
  }

  says(id: string, lines: readonly string[]): void {
    this.running(id).said.push(...lines);
    this.#requests.tell();
  }

  exits(id: string, code: number): void {
    const found = this.running(id);
    found.info = exited(found.info, code);
    this.#requests.tell();
  }

  #at(id: string): Container {
    const found = this.#containers.get(id);
    if (found === undefined) throw new NoSuchContainerError('no such container');
    return found;
  }

  #create(order: ContainerOrder): Promise<string> {
    const { owner, provider, command, needs_graphics } = order;
    return this.#requests.ask('create', { owner, provider, command, needs_graphics }, () => {
      this.#created += 1;
      const id = `container-${String(this.#created)}`;
      const info = { id, attempt: order.attempt, session: owner.id, running: false, started: false, network_open: true, exit_code: 0 };
      this.#containers.set(id, { info, order, said: [] });
      return id;
    });
  }

  #start(id: string): Promise<void> {
    return this.#requests.ask('start', id, () => {
      const found = this.#at(id);
      if (found.info.started) throw new Error(`${id} was started twice`);
      found.info = { ...found.info, running: true, started: true, exit_code: null };
    });
  }

  #remove(id: string): void {
    if (this.#containers.get(id)?.info.running) throw new ExecutorFailedError('podman does not remove a running container');
    this.#containers.delete(id);
  }

  async *#lines({ container, after, follow }: LogRequest, signal?: AbortSignal): AsyncGenerator<string> {
    for (let read = after; signal?.aborted !== true;) {
      this.#requests.requirePodman();
      const { said, info } = this.#at(container);
      const line = said[read];
      if (line !== undefined) {
        read += 1;
        yield `${line}\n`;
      } else if (follow && info.running) await this.#requests.news(signal);
      else return;
    }
  }

  #ask<T>(work: () => T): Promise<T> {
    return Promise.resolve().then(() => {
      this.#requests.requirePodman();
      return work();
    });
  }

  readonly port: ContainerPort = {
    create: (order) => this.#create(order),
    start: (id) => this.#start(id),
    stop: (id) =>
      this.#requests.ask('stop', id, () => {
        const found = this.#containers.get(id);
        if (found !== undefined) found.info = exited(found.info, STOPPED);
      }),
    remove: (id) => this.#requests.ask('remove', id, () => this.#remove(id)),
    discard: (id) => this.#requests.ask('discard', id, () => void this.#containers.delete(id)),
    releaseNetwork: (id) =>
      this.#requests.ask('release_network', id, () => {
        const found = this.#containers.get(id);
        if (found !== undefined) found.info = { ...found.info, network_open: false };
        return null;
      }),
    removeAbandonedNetworks: () => this.#ask(() => undefined),
    inspect: (id) => this.#ask(() => this.#at(id).info),
    list: () => this.#ask(() => [...this.#containers.values()].map(({ info }) => info)),
    readLines: (request, signal) => this.#lines(request, signal),
    ceiling: () => Promise.resolve({ cpus: 1, memory_bytes: 2 ** 30 }),
    load: () => this.#ask(() => []),
  };

  readonly node: NodePort = {
    isAvailable: () => Promise.resolve(!this.#requests.isGone),
    hasImage: () => Promise.resolve(this.#requests.isGone ? null : true),
    isImageOld: () => Promise.resolve(false),
    checkFreeSpace: () => Promise.resolve(10 ** 10),
    workspaceProblem: () => Promise.resolve(null),
    askLimits: () => {
      throw new ExecutorFailedError('The pretend agents know no limits');
    },
    signInMark: () => Promise.resolve(null),
  };
}
