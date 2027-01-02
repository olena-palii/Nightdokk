import {
  ContainerNotStoppedError,
  ExpectedError,
  InvalidValueError,
  NodeTimeoutError,
  NodeUnavailableError,
  NotFoundError,
} from '../core/errors.ts';
import type { ContainerInfo, Executor, Executors } from '../core/executor.ts';
import type { Log } from '../core/log.ts';
import type { ClockPort } from '../core/providers.ts';
import type { EventRepositoryPort, SessionRepositoryPort } from '../core/repositories.ts';
import type { Session } from '../core/session.ts';

type SessionOnNode = Pick<Session, 'id' | 'node_id'>;

interface ContainerParts {
  readonly sessions: SessionRepositoryPort;
  readonly events: EventRepositoryPort;
  readonly executors: Executors;
  readonly clock: ClockPort;
  readonly log: Log;
}

const isRefusal = (error: unknown): error is ExpectedError =>
  error instanceof ExpectedError && !(error instanceof NotFoundError) && !(error instanceof InvalidValueError);

export class SessionContainers {
  readonly #parts: ContainerParts;

  constructor(parts: ContainerParts) {
    this.#parts = parts;
  }

  async ofSession({ id, node_id }: SessionOnNode): Promise<ContainerInfo[]> {
    const containers = await this.#parts.executors.of(node_id).containers.list();
    return containers.filter((container) => container.session === id);
  }

  async stopAll(session: SessionOnNode, { ended = null }: { ended?: string | null } = {}): Promise<void> {
    for (const container of await this.#askTwice(session, () => this.ofSession(session))) {
      if (!container.started) await this.#discard(session, container.id);
      else if (container.running) await this.stop(session, container.id);
      else if (container.network_open || container.id === ended) await this.closeNetwork(session, container.id);
    }
  }

  async mayStillRun(session: SessionOnNode): Promise<boolean> {
    try {
      return (await this.ofSession(session)).some(({ running }) => running);
    } catch (error) {
      if (error instanceof NodeUnavailableError) return true;
      if (!isRefusal(error) || (await this.#parts.executors.of(session.node_id).node.isAvailable())) throw error;
      return true;
    }
  }

  async stopUnneeded(session: Session): Promise<void> {
    const needed = session.state === 'running' ? session.container_id : null;
    const failures: unknown[] = [];
    for (const container of await this.ofSession(session)) {
      if (container.id === needed) continue;
      try {
        await this.#stopOnce(session, container);
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length > 0) throw new AggregateError(failures, 'Not every container stopped');
  }

  async stop(session: SessionOnNode, containerId: string): Promise<void> {
    await this.#askTwice(session, ({ containers }) => containers.stop(containerId));
    await this.closeNetwork(session, containerId);
  }

  async closeNetwork(session: SessionOnNode, containerId: string): Promise<boolean> {
    try {
      await this.#reportNetwork(session, containerId);
    } catch (error) {
      this.#parts.log.error(`The refused hosts of session ${session.id} are not reported`, error);
      return false;
    }
    return true;
  }

  async #stopOnce(session: SessionOnNode, { id, started, running, network_open }: ContainerInfo): Promise<void> {
    const { containers } = this.#parts.executors.of(session.node_id);
    if (!started) return containers.discard(id);
    if (running) await containers.stop(id);
    if (running || network_open) await this.#reportNetwork(session, id);
  }

  #discard(session: SessionOnNode, containerId: string): Promise<void> {
    return this.#askTwice(session, ({ containers }) => containers.discard(containerId));
  }

  async #askTwice<T>({ node_id }: SessionOnNode, ask: (executor: Executor) => Promise<T>): Promise<T> {
    const executor = this.#parts.executors.of(node_id);
    try {
      return await ask(executor);
    } catch (error) {
      if (!isRefusal(error)) throw error;
      this.#parts.log.error('Podman refused, trying once more', error);
      if (!(await executor.node.isAvailable())) throw new NodeUnavailableError();
    }
    try {
      return await ask(executor);
    } catch (error) {
      if (!isRefusal(error)) throw error;
      const isAnswer = !(error instanceof NodeTimeoutError) && (await executor.node.isAvailable());
      throw isAnswer ? new ContainerNotStoppedError(error) : new NodeUnavailableError({ cause: error });
    }
  }

  async #reportNetwork({ id, node_id }: SessionOnNode, containerId: string): Promise<void> {
    const { sessions, events, executors, clock } = this.#parts;
    const payload = await executors.of(node_id).containers.releaseNetwork(containerId);
    if (payload === null) return;
    sessions.transaction(() => {
      if (events.claimNetworkReport(id, containerId)) events.appendEvent(id, { kind: 'network_blocked', payload }, clock.now());
    });
  }
}
