import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { NodeUnavailableError } from '../../core/errors.ts';
import type { ContainerPort, Executor } from '../../core/executor.ts';
import { commandOf, numberIn, type Work } from './pretendAgent.ts';
import type { Report } from './report.ts';

export const IMAGE = 'localhost/nightdokk-session:dev';

export interface Agent {
  readonly container: string;
  readonly work: Work;
  seen: number;
  arrived: number;
  mistakes: string[];
  resumed: number;
}

export class Agents {
  readonly #executor: Pick<Executor, 'containers' | 'files'>;
  readonly #data: string;
  readonly #report: Report;

  constructor(executor: Pick<Executor, 'containers' | 'files'>, data: string, report: Report) {
    this.#executor = executor;
    this.#data = data;
    this.#report = report;
  }

  get containers(): ContainerPort {
    return this.#executor.containers;
  }

  async create(work: Work, attempt: string = randomUUID()): Promise<string> {
    const session = randomUUID();
    const owner = { kind: 'session', id: session } as const;
    await this.#executor.files.createFolders(session);
    mkdirSync(path.join(this.#data, 'sessions', session, 'workspace'), { recursive: true });
    const order = { attempt, owner, workspace: owner, image: IMAGE, command: commandOf(work), provider: null, hosts: [] };
    return await this.#report.timed('create a container', () => this.containers.create({ ...order, needs_graphics: false }));
  }

  async begin(work: Work): Promise<Agent> {
    const container = await this.create(work);
    await this.#report.timed('start a container', () => this.containers.start(container));
    return { container, work, seen: 0, arrived: 0, mistakes: [], resumed: 0 };
  }

  async follow(agent: Agent, signal: AbortSignal): Promise<void> {
    for (;;) {
      try {
        await this.#read(agent, signal);
        return;
      } catch (error) {
        if (signal.aborted) return;
        if (!(error instanceof NodeUnavailableError)) throw error;
        agent.resumed += 1;
        await wait(500);
      }
    }
  }

  async #read(agent: Agent, signal: AbortSignal): Promise<void> {
    const request = { container: agent.container, after: agent.seen, follow: true, max_bytes: null };
    for await (const line of this.containers.readLines(request, signal)) {
      const number = numberIn(line);
      agent.arrived += 1;
      if (number === agent.seen + 1) agent.seen = number;
      else agent.mistakes.push(`after line ${String(agent.seen)} came ${JSON.stringify(line.slice(0, 80))}`);
    }
  }
}
