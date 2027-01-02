import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { ExpectedError, NodeTimeoutError, NodeUnavailableError } from '../core/errors.ts';
import type { ContainerInfo, ContainerOrder, ContainerPort } from '../core/executor.ts';
import type { Log } from '../core/log.ts';
import { StartRefusedError } from '../core/providers.ts';

const MOST_CONTAINERS = 3;
const LONGEST_ASKING_MS = 60_000;
const BETWEEN_TRIES_MS = 5000;

export type AgentOrder = Omit<ContainerOrder, 'attempt'>;
type Created = Pick<ContainerInfo, 'id' | 'started'>;

interface Waiting {
  readonly now: () => number;
  readonly pause: (milliseconds: number) => Promise<unknown>;
}

const REAL_WAITING: Waiting = { now: () => performance.now(), pause: (milliseconds) => wait(milliseconds) };

interface Wanted {
  readonly isWanted: () => boolean;
  readonly containers: ContainerPort;
  readonly order: AgentOrder;
  readonly beforeStart?: () => Promise<void>;
  readonly mayStart: () => boolean;
}

const isWithoutAnswer = (error: unknown): error is Error => error instanceof NodeTimeoutError || error instanceof NodeUnavailableError;

export class AgentStarts {
  readonly #log: Log;
  readonly #waiting: Waiting;

  constructor(log: Log, waiting = REAL_WAITING) {
    this.#log = log;
    this.#waiting = waiting;
  }

  async start(wanted: Wanted): Promise<string> {
    for (let number = 1; ; number += 1) {
      const { id, started } = await this.#create(wanted);
      if (started) return id;
      const unanswered = await this.#lookAndSend(wanted, id);
      if (unanswered === null || (await this.#hasStarted(wanted, id))) return id;
      if (number === MOST_CONTAINERS) throw unanswered;
      if (!wanted.isWanted()) throw new StartRefusedError();
    }
  }

  async #create(wanted: Wanted): Promise<Created> {
    const attempt = randomUUID();
    for (let number = 1; ; number += 1) {
      try {
        return { id: await wanted.containers.create({ ...wanted.order, attempt }), started: false };
      } catch (error) {
        if (!isWithoutAnswer(error)) throw error;
        const found = await this.#usable(wanted, attempt);
        if (found !== undefined) return found;
        if (number === MOST_CONTAINERS) throw error;
      }
      await this.#pauseWhileWanted(wanted);
    }
  }

  async #pauseWhileWanted({ isWanted }: Wanted): Promise<void> {
    if (!isWanted()) throw new StartRefusedError();
    await this.#waiting.pause(BETWEEN_TRIES_MS);
    if (!isWanted()) throw new StartRefusedError();
  }

  async #usable(wanted: Wanted, attempt: string): Promise<Created | undefined> {
    const found = await this.#find(wanted, (container) => container.attempt === attempt);
    if (found === undefined || found.started || found.network_open) return found;
    await this.untilAnswered(wanted, () => wanted.containers.discard(found.id));
    return undefined;
  }

  async #lookAndSend({ containers, beforeStart, mayStart }: Wanted, id: string): Promise<Error | null> {
    let isSent = false;
    try {
      await beforeStart?.();
      if (!mayStart()) throw new StartRefusedError();
      isSent = true;
      await containers.start(id);
      return null;
    } catch (error) {
      if (isSent && isWithoutAnswer(error)) return error;
      await this.#giveBack(containers, id);
      throw error;
    }
  }

  async #hasStarted(wanted: Wanted, id: string): Promise<boolean> {
    try {
      const found = await this.#find(wanted, (container) => container.id === id);
      if (found?.started === false) await this.untilAnswered(wanted, () => wanted.containers.discard(id));
      return found?.started === true;
    } catch (error) {
      await this.#giveBack(wanted.containers, id);
      throw error;
    }
  }

  async #find(wanted: Wanted, isIt: (container: ContainerInfo) => boolean): Promise<ContainerInfo | undefined> {
    const all = await this.untilAnswered(wanted, () => wanted.containers.list());
    return all.find(isIt);
  }

  async #giveBack(containers: ContainerPort, id: string): Promise<void> {
    try {
      await containers.discard(id);
    } catch (error) {
      this.#log.error(`Container ${id}, whose start failed, is left to the cleanup`, error);
    }
  }

  async untilAnswered<T>({ isWanted }: Pick<Wanted, 'isWanted'>, ask: () => Promise<T>): Promise<T> {
    const lastRetry = this.#waiting.now() + LONGEST_ASKING_MS - BETWEEN_TRIES_MS;
    for (;;) {
      try {
        return await ask();
      } catch (error) {
        if (!(error instanceof ExpectedError) || this.#waiting.now() >= lastRetry || !isWanted()) throw error;
        this.#log.warning(`A start is not clear yet, asking again: ${error.message}`);
      }
      await this.#waiting.pause(BETWEEN_TRIES_MS);
    }
  }
}
