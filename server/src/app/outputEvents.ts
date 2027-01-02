import { Ending } from '../core/endings.ts';
import { create } from '../core/model.ts';
import type { ClockPort, ProviderEvent } from '../core/providers.ts';
import type { LimitRepositoryPort, TokenUsageRepositoryPort } from '../core/repositories.ts';
import { changeSession, type Session } from '../core/session.ts';
import type { SignInRepositoryPort } from '../core/starts.ts';
import { newWarnings, type OutputLine, withoutWarnings } from './outputLimits.ts';
import { followReconnects, holdForEvent, holdForSignIn, progressed, withKnownLimits } from './recovery.ts';
import type { SessionRecords, SessionStates } from './sessionStates.ts';
import { noteOutput } from './signIns.ts';
import { trackToolCalls } from './stops.ts';

export interface OutputRecords extends SessionRecords {
  readonly usage: TokenUsageRepositoryPort;
  readonly limits: LimitRepositoryPort;
  readonly signIns: SignInRepositoryPort;
}

const ENDINGS = ['stop', 'waiting_input', 'rate_limit', 'retry', 'connection_lost', 'completed', 'error', 'conversation_lost'] as const;
type EndingEvent = Extract<ProviderEvent, { kind: (typeof ENDINGS)[number] }>;

export const endsTheWork = ({ kind }: ProviderEvent): boolean => (ENDINGS as readonly string[]).includes(kind);

export class OutputEvents {
  readonly #records: OutputRecords;
  readonly #states: SessionStates;
  readonly #clock: ClockPort;

  constructor(records: OutputRecords, states: SessionStates, clock: ClockPort) {
    this.#records = records;
    this.#states = states;
    this.#clock = clock;
  }

  save(before: Session, line: OutputLine, position: number): Session {
    const { sessions, events: saved, limits, signIns } = this.#records;
    const now = this.#clock.now();
    const warnings = newWarnings(line.events, saved, before.id);
    const found = withoutWarnings(line.events);
    const events = withKnownLimits(limits, before.provider, found, now);
    const offset = found.length > 0 ? line.index + 1 : before.stream_line_offset;
    const written = changeSession(before, { stream_line_offset: offset, last_activity_at: now });
    sessions.updateSession(written);
    let session = followReconnects(written, line.events);
    noteOutput(signIns, session, events, now);
    for (const shape of warnings) {
      this.#states.event(session, { kind: 'warning', payload: { shape, provider: session.provider, stream_offset: position } });
    }
    for (const event of events) {
      session = this.#handle(progressed(trackToolCalls(session, event), event), event);
      if (session.ending) return session;
    }
    if (session !== written) sessions.updateSession(session);
    return session;
  }

  #handle(session: Session, event: ProviderEvent): Session {
    const states = this.#states;
    switch (event.kind) {
      case 'session_id':
        return changeSession(session, { provider_session_id: event.session_id });
      case 'token_usage':
        this.#recordUsage(session, event);
        return session;
      case 'tool_call':
        states.event(session, { kind: 'tool_call', payload: { name: event.name } });
        return session;
      case 'warning':
      case 'tool_result':
      case 'reconnecting':
        return session;
      default:
        return this.#end(session, event);
    }
  }

  #end(session: Session, event: EndingEvent): Session {
    const states = this.#states;
    switch (event.kind) {
      case 'stop':
        return this.#stopOrWait(session, event);
      case 'waiting_input': {
        const asked = states.event(session, { kind: 'input_requested', payload: { prompt: event.prompt } });
        return states.saveEnding(session, create(Ending, { state: 'waiting_input', question_id: asked.id }));
      }
      case 'rate_limit':
      case 'retry':
      case 'connection_lost':
        return states.hold(session, holdForEvent(this.#records.limits, session, event, this.#clock.now()));
      case 'completed':
        return states.saveEnding(session, create(Ending, { state: 'completed' }));
      case 'error':
      case 'conversation_lost':
        return states.saveFailure(session, event.message);
    }
  }

  #recordUsage({ id, provider, provider_session_id }: Session, event: Extract<ProviderEvent, { kind: 'token_usage' }>): void {
    this.#records.usage.recordUsage({
      session_id: id,
      provider,
      account_id: 'default',
      model: event.model,
      counts: event.counts,
      recorded_at: this.#clock.now(),
      total_key: [provider_session_id ?? '', event.total_of],
    });
  }

  #stopOrWait(session: Session, { stop, message }: Extract<ProviderEvent, { kind: 'stop' }>): Session {
    if (stop !== 'sign_in' || session.provider_session_id === null) return this.#states.saveFailure(session, { kind: stop, message });
    return this.#states.hold(session, holdForSignIn(session, message, this.#clock.now()));
  }
}
