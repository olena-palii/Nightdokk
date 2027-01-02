import { NotFoundError, StoppingError } from '../core/errors.ts';
import type { ContainerInfo, ContainerPort, ExecutorsForRecovery } from '../core/executor.ts';
import type { Log } from '../core/log.ts';
import type { ClockPort } from '../core/providers.ts';
import type { EventRepositoryPort, SessionRepositoryPort } from '../core/repositories.ts';
import type { Session } from '../core/session.ts';
import { later, type Time } from '../core/time.ts';
import { SessionContainers } from './containers.ts';
import type { ContainersInUse } from './sessions.ts';
import type { SessionStops } from './sessionStops.ts';
import type { StartGate } from './starting.ts';

const TRY_AGAIN_MS = [10_000, 30_000, 60_000] as const;
const LONGEST_WAIT_MS = 300_000;
const REPORT_TRIES = 3;
const NETWORKS = 'networks';

interface CleanupParts {
  readonly sessions: SessionRepositoryPort;
  readonly events: EventRepositoryPort;
  readonly executors: ExecutorsForRecovery;
  readonly stops: Pick<SessionStops, 'changeContainers'>;
  readonly starts: Pick<StartGate, 'starting'>;
  readonly inUse: Pick<ContainersInUse, 'has'>;
  readonly clock: ClockPort;
  readonly log: Log;
}

interface Failure {
  readonly count: number;
  readonly notBefore: Time;
}

interface OfNode {
  failures: ReadonlyMap<string, Failure>;
  missedReports: ReadonlyMap<string, number>;
}

const shown = (milliseconds: number): string => new Date(milliseconds).toISOString().slice(12, 19);

const isLive = ({ running, network_open, started }: ContainerInfo): boolean => running || network_open || !started;

export class ContainerCleanup {
  readonly #parts: CleanupParts;
  readonly #containers: SessionContainers;
  readonly #nodes = new Map<string, OfNode>();

  constructor(parts: CleanupParts) {
    this.#parts = parts;
    this.#containers = new SessionContainers({ ...parts, executors: { of: (nodeId) => parts.executors.beforeRecovery(nodeId) } });
  }

  hasStopped(nodeId: string, sessionId: string): boolean {
    return !this.#of(nodeId).failures.has(sessionId);
  }

  async stopUnneeded(nodeId: string): Promise<void> {
    const containers = this.#portOf(nodeId);
    const listed = await containers.list();
    const unused = listed.filter(({ session }) => !this.#parts.inUse.has(session));
    const owners = new Set(unused.map(({ session }) => session));
    const known = new Set([...owners].filter((owner) => this.#knows(owner)));
    const live = new Set(unused.filter(isLive).map(({ session }) => session));
    this.#forgetFailures(nodeId, (key) => key === NETWORKS || live.has(key) || (owners.has(key) && !known.has(key)));
    for (const sessionId of known) {
      if (!live.has(sessionId)) continue;
      await this.#try(nodeId, sessionId, () => this.#change(sessionId, (session) => this.#containers.stopUnneeded(session)));
    }
    for (const { id, session } of unused) {
      if (!known.has(session)) await this.#try(nodeId, session, () => containers.discard(id));
    }
    await this.#try(nodeId, NETWORKS, () => containers.removeAbandonedNetworks());
  }

  async removeFinished(nodeId: string): Promise<void> {
    const listed = await this.#portOf(nodeId).list();
    const ended = listed.filter(({ running }) => !running);
    const own = this.#of(nodeId);
    own.missedReports = new Map(ended.map(({ id }) => [id, own.missedReports.get(id) ?? 0]));
    const owners = new Set(ended.map(({ session }) => session));
    for (const sessionId of owners) {
      if (!this.#knows(sessionId)) continue;
      await this.#logged(sessionId, () => this.#change(sessionId, (session) => this.#removeEnded(session)));
    }
  }

  async #removeEnded(session: Session): Promise<void> {
    if (session.state === 'provisioning' || session.state === 'running') return;
    for (const { id, running } of await this.#containers.ofSession(session)) {
      if (!running) await this.#logged(session.id, () => this.#remove(session, id));
    }
  }

  async #remove(session: Session, containerId: string): Promise<void> {
    if (!(await this.#containers.closeNetwork(session, containerId)) && this.#mayReportLater(session.node_id, containerId)) return;
    await this.#portOf(session.node_id).remove(containerId);
  }

  #mayReportLater(nodeId: string, containerId: string): boolean {
    const own = this.#of(nodeId);
    const missed = (own.missedReports.get(containerId) ?? 0) + 1;
    own.missedReports = new Map([...own.missedReports, [containerId, missed]]);
    return missed < REPORT_TRIES;
  }

  async #try(nodeId: string, key: string, stop: () => Promise<void>): Promise<void> {
    const { clock, log } = this.#parts;
    const own = this.#of(nodeId);
    const failure = own.failures.get(key);
    if (failure !== undefined && clock.now() < failure.notBefore) return;
    try {
      await stop();
      this.#forgetFailures(nodeId, (each) => each !== key);
    } catch (error) {
      if (error instanceof StoppingError) throw error;
      const count = failure?.count ?? 0;
      const wait = TRY_AGAIN_MS[count] ?? LONGEST_WAIT_MS;
      own.failures = new Map([...own.failures, [key, { count: count + 1, notBefore: later(clock.now(), wait) }]]);
      const what = key === NETWORKS ? 'An abandoned network' : `A container of ${key}`;
      log.error(`${what} is not removed yet, next try in ${shown(wait)}`, error);
    }
  }

  async #logged(sessionId: string, work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      if (error instanceof StoppingError) throw error;
      this.#parts.log.error(`A container of session ${sessionId} could not be removed`, error);
    }
  }

  #change(sessionId: string, change: (session: Session) => Promise<void>): Promise<void> {
    return this.#parts.starts.starting(() => this.#parts.stops.changeContainers(sessionId, change));
  }

  #forgetFailures(nodeId: string, isKept: (key: string) => boolean): void {
    const own = this.#of(nodeId);
    own.failures = new Map([...own.failures].filter(([key]) => isKept(key)));
  }

  #knows(sessionId: string): boolean {
    try {
      this.#parts.sessions.getSession(sessionId);
    } catch (error) {
      if (error instanceof NotFoundError) return false;
      throw error;
    }
    return true;
  }

  #portOf(nodeId: string): ContainerPort {
    return this.#parts.executors.beforeRecovery(nodeId).containers;
  }

  #of(nodeId: string): OfNode {
    const found = this.#nodes.get(nodeId) ?? { failures: new Map(), missedReports: new Map() };
    this.#nodes.set(nodeId, found);
    return found;
  }
}
