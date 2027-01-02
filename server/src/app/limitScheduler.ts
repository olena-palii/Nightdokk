import { StoppingError } from '../core/errors.ts';
import type { Executors } from '../core/executor.ts';
import type { Log } from '../core/log.ts';
import type { ClockPort, ConnectionsPort } from '../core/providers.ts';
import type { LimitRepositoryPort, SessionRepositoryPort } from '../core/repositories.ts';
import type { ResumeProblem, Session } from '../core/session.ts';
import { millisecondsBetween, type Time } from '../core/time.ts';
import type { FailedStarts } from './failedStarts.ts';
import type { LogReaders } from './logReaders.ts';
import type { NodeStates } from './nodes.ts';
import { holdForLearnedReset } from './recovery.ts';
import type { SessionHolds } from './sessionHolds.ts';
import { NO_CONNECTION } from './sessionLaunches.ts';
import type { SessionService } from './sessionService.ts';
import type { SessionStops } from './sessionStops.ts';
import type { SignIns } from './signIns.ts';
import { isStalled, stoppedBy, whileRunning } from './stops.ts';

const TICK_GAP_MS = 60_000;

interface SchedulerParts {
  readonly nodeId: string;
  readonly sessions: Pick<SessionRepositoryPort, 'listSessions' | 'listResumableSessions'>;
  readonly limits: LimitRepositoryPort;
  readonly executors: Executors;
  readonly nodes: Pick<NodeStates, 'requireAvailable'>;
  readonly connections: Pick<ConnectionsPort, 'checkNow' | 'holds' | 'brokeSince'>;
  readonly signIns: Pick<SignIns, 'readMarks' | 'resumeHold'>;
  readonly service: Pick<SessionService, 'resumeLimit'>;
  readonly holds: SessionHolds;
  readonly stops: Pick<SessionStops, 'end'>;
  readonly readers: Pick<LogReaders, 'startMissing' | 'quietFrom'>;
  readonly failedStarts: Pick<FailedStarts, 'saveAgain'>;
  readonly clock: ClockPort;
  readonly log: Log;
}

interface Silent {
  readonly session: Session;
  readonly quietFrom: Time;
}

const asError = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)));

export class LimitScheduler {
  readonly #parts: SchedulerParts;
  #lastTick: Time | null = null;
  #quietFrom: Time;

  constructor(parts: SchedulerParts) {
    this.#parts = parts;
    this.#quietFrom = parts.clock.now();
  }

  async tick({ isDown = false } = {}): Promise<void> {
    const { nodeId, sessions, signIns, readers, failedStarts, clock } = this.#parts;
    await failedStarts.saveAgain();
    await signIns.readMarks(nodeId);
    if (!isDown) await readers.startMissing(nodeId);
    const now = clock.now();
    if (this.#lastTick === null || millisecondsBetween(this.#lastTick, now) > TICK_GAP_MS) this.#quietFrom = now;
    this.#lastTick = now;
    const isHere = ({ node_id }: Session): boolean => node_id === nodeId;
    const waiting = sessions.listResumableSessions().filter(isHere);
    const running = sessions.listSessions({ state: 'running' }).filter(isHere);
    for (const session of waiting) await this.#skippingErrors(session, () => this.#resumeIfDue(session, now, isDown));
    await this.#stopStalled(now, running);
  }

  restartSilence(): void {
    this.#quietFrom = this.#parts.clock.now();
  }

  async #skippingErrors({ id }: Session, work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      if (error instanceof StoppingError) throw error;
      this.#parts.log.error(`The limit scheduler skipped session ${id}`, error);
    }
  }

  async #resumeIfDue(session: Session, now: Time, isDown: boolean): Promise<void> {
    const { limits, holds, clock } = this.#parts;
    const learned = holdForLearnedReset(limits, session, clock.now());
    if (learned !== null) return holds.changePause(session, learned);
    if (session.paused_limit === null || session.paused_limit.resume_at > now) return;
    if (this.#parts.connections.holds(session.provider)) return this.#resumeIfSignedIn(session);
    const known: readonly (ResumeProblem['kind'] | undefined)[] = isDown ? ['no_connection', 'node_unavailable'] : ['no_connection'];
    if (!known.includes(session.recovery.problem?.kind)) await holds.noteProblem(session, NO_CONNECTION);
  }

  async #resumeIfSignedIn(session: Session): Promise<void> {
    const problem = this.#parts.signIns.resumeHold(session);
    if (problem === null) await this.#resume(session);
    else if (session.recovery.problem?.kind !== problem.kind) await this.#parts.holds.noteProblem(session, problem);
  }

  async #resume(session: Session): Promise<void> {
    const { nodeId, nodes, service, holds, log } = this.#parts;
    try {
      await nodes.requireAvailable(nodeId);
      await service.resumeLimit(session.id);
    } catch (error) {
      if (error instanceof StoppingError) throw error;
      log.error(`Session ${session.id} could not resume`, error);
      await holds.holdForProblem(session, asError(error));
    }
  }

  async #stopStalled(now: Time, running: readonly Session[]): Promise<void> {
    const { nodeId, executors, readers } = this.#parts;
    const stalled = running
      .map((session): Silent => ({ session, quietFrom: readers.quietFrom(session, this.#quietFrom) }))
      .filter(({ session, quietFrom }) => isStalled(session, now, quietFrom));
    if (stalled.length === 0) return;
    if (!(await executors.of(nodeId).node.isAvailable())) {
      this.#quietFrom = now;
      return;
    }
    for (const silent of stalled) await this.#skippingErrors(silent.session, () => this.#stopSilent(silent, now));
  }

  async #stopSilent({ session, quietFrom }: Silent, now: Time): Promise<void> {
    const { connections, holds, stops } = this.#parts;
    const { id, provider, container_id } = session;
    if (!(await connections.checkNow(provider))) return;
    const still = (current: Session): boolean => current.container_id === container_id && isStalled(current, now, quietFrom);
    const lastOutput = session.last_activity_at ?? session.updated_at;
    if (connections.brokeSince(provider, lastOutput)) await holds.waitForConnection(id, still);
    else await stops.end(id, stoppedBy('stalled'), whileRunning(still));
  }
}
