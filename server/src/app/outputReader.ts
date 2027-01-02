import { NodeUnavailableError, UnknownProviderError } from '../core/errors.ts';
import type { Executors } from '../core/executor.ts';
import type { Locks } from '../core/lock.ts';
import type { ClockPort, ProviderPort, Providers } from '../core/providers.ts';
import type { SessionRepositoryPort } from '../core/repositories.ts';
import { isFinishing, type Session } from '../core/session.ts';
import { endsTheWork, type OutputEvents } from './outputEvents.ts';
import { type OpenLog, OUTPUT_FULL, type OutputLimits, type OutputLine } from './outputLimits.ts';
import { holdForExit, UNFINISHED } from './recovery.ts';
import type { SessionStates } from './sessionStates.ts';
import type { SessionStops } from './sessionStops.ts';

interface ReaderParts {
  readonly sessions: SessionRepositoryPort;
  readonly executors: Executors;
  readonly providers: Providers;
  readonly clock: ClockPort;
  readonly logTurns: Locks;
  readonly savedLog: (sessionId: string) => OpenLog;
  readonly events: OutputEvents;
  readonly limits: OutputLimits;
  readonly states: SessionStates;
  readonly stops: SessionStops;
}

interface Reading {
  readonly session: Session;
  readonly container: string;
  readonly provider: ProviderPort;
  readonly saved: OpenLog;
}

export const isRead = (session: Session, container: string): boolean =>
  session.state === 'running' && session.container_id === container && !isFinishing(session);

export class OutputReader {
  readonly #parts: ReaderParts;
  readonly #ended = new Set<string>();

  constructor(parts: ReaderParts) {
    this.#parts = parts;
  }

  noteEnded(container: string): void {
    this.#ended.add(container);
  }

  hasEnded(container: string): boolean {
    return this.#ended.has(container);
  }

  forgetAllBut(running: ReadonlySet<string>): void {
    for (const container of this.#ended) if (!running.has(container)) this.#ended.delete(container);
  }

  readsOnAfterAnOutage({ container_id, provider_session_id }: Session): boolean {
    return (container_id !== null && this.#ended.has(container_id)) || provider_session_id === null;
  }

  async read(sessionId: string, container: string): Promise<void> {
    const session = this.#stored(sessionId);
    const provider = this.#parts.providers.get(session.provider);
    if (provider === undefined) throw new UnknownProviderError(session.provider);
    const reading = { session, container, provider, saved: this.#parts.savedLog(sessionId) };
    const after = await this.#open(reading);
    if (after === null) return;
    let index = after;
    for await (const text of this.#lines(reading, after)) {
      const line = { index, raw: Buffer.from(text), events: provider.parseStreamLine(text) };
      if (!(await this.#saveAndGoOn(reading, line))) return;
      index += 1;
    }
    await this.#finish(reading);
  }

  #stored(sessionId: string): Session {
    return this.#parts.sessions.getSession(sessionId);
  }

  #open({ session: { id }, container, saved }: Reading): Promise<number | null> {
    return this.#parts.logTurns.hold(id, async () => {
      const session = this.#stored(id);
      if (!isRead(session, container)) return null;
      await saved.open(session);
      return session.stream_line_offset;
    });
  }

  #lines({ session, container }: Reading, after: number): AsyncIterable<string> {
    const hasEnded = this.#ended.has(container);
    const { containers } = this.#parts.executors.of(session.node_id);
    return containers.readLines({ container, after, follow: !hasEnded, max_bytes: hasEnded ? this.#parts.limits.maxBytes : null });
  }

  async #saveAndGoOn(reading: Reading, line: OutputLine): Promise<boolean> {
    const { id } = reading.session;
    const isEnding = line.events.some(endsTheWork);
    if (isEnding || (await this.#save(reading, line)) === 'full') {
      if (!this.#isSavedAlready(reading, line)) {
        await this.#parts.stops.reportAfter(id, async () => (await this.#save(reading, line, { mayEnd: true })) === 'saved');
      }
    }
    return isRead(this.#stored(id), reading.container);
  }

  #isSavedAlready({ session: { id }, container }: Reading, { index }: OutputLine): boolean {
    const session = this.#stored(id);
    return isRead(session, container) && index < session.stream_line_offset;
  }

  #save({ session: { id }, container, saved }: Reading, line: OutputLine, { mayEnd = false } = {}): Promise<'saved' | 'full' | 'over'> {
    const { logTurns, limits, states, stops, events } = this.#parts;
    const isNew = (session: Session): boolean => isRead(session, container) && line.index >= session.stream_line_offset;
    return logTurns.hold(id, async () => {
      const session = this.#stored(id);
      if (!isNew(session)) return 'over';
      if (await limits.isFull(saved, line, session)) {
        if (!mayEnd) return 'full';
        return stops.saveIfStill(id, isNew, (current) => states.saveFailure(current, OUTPUT_FULL)) ? 'saved' : 'over';
      }
      const position = await saved.save(line.raw, session);
      return stops.saveIfStill(id, isNew, (current) => events.save(current, line, position)) ? 'saved' : 'over';
    });
  }

  async #finish({ session: { id, node_id }, container }: Reading): Promise<void> {
    const { executors, stops, states, clock } = this.#parts;
    if (!isRead(this.#stored(id), container)) return;
    const { containers, node } = executors.of(node_id);
    const { exit_code: code } = await containers.inspect(container);
    const isAvailable = code === 0 || (await node.isAvailable());
    if (!isAvailable && this.readsOnAfterAnOutage(this.#stored(id))) throw new NodeUnavailableError();
    const still = (session: Session): boolean => isRead(session, container);
    await stops.report(id, still, (session) => {
      if (code === 0) return states.saveFailure(session, UNFINISHED);
      return states.hold(session, holdForExit(session, code, { now: clock.now(), isAvailable }));
    });
  }
}
