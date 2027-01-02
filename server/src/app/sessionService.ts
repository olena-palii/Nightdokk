import { InvalidValueError, UnknownProviderError } from '../core/errors.ts';
import type { Executors } from '../core/executor.ts';
import { Locks } from '../core/lock.ts';
import { create } from '../core/model.ts';
import type { ClockPort, ConnectionsPort, ProviderPort, Providers } from '../core/providers.ts';
import type { ArtifactRepositoryPort } from '../core/repositories.ts';
import { changeSession, Recovery, type Session } from '../core/session.ts';
import { agentOrder } from './launching.ts';
import type { LogReaders } from './logReaders.ts';
import { requireOpenQuestion } from './replyQuestion.ts';
import { pathForTheAgent, type ReplyUploads } from './replyUploads.ts';
import type { SessionLaunches } from './sessionLaunches.ts';
import type { ProjectPlaceOf, ReplyFile, ServerDisk, SessionsForRuns, SignInQuestions, StartOptions } from './sessions.ts';
import type { SessionRecords, SessionStates } from './sessionStates.ts';
import type { Accepted, SessionStops } from './sessionStops.ts';
import type { StartGate } from './starting.ts';
import { acknowledged } from './stops.ts';
import type { WaitingActions } from './waitingActions.ts';
import { findSource, prepareWorkspace } from './workspaceSources.ts';

const CONTINUE = 'Continue the previous task.';
const CONTINUE_A_CUT_OFF_ANSWER =
  'The connection was lost and your last answer was cut off. Some of what you did may already ' +
  'have taken effect. Before you repeat a step, check whether your last commit, push, `gh` call ' +
  `or other command already happened. Then go on. ${CONTINUE}`;

export interface StartSignIns {
  readMark(session: Session): Promise<void>;
  noteStart(session: Session, options: { isHeld: boolean }): void;
}

export interface ServiceParts {
  readonly records: SessionRecords & { readonly artifacts: ArtifactRepositoryPort };
  readonly executors: Executors;
  readonly serverDisk: ServerDisk;
  readonly projectPlaceOf: ProjectPlaceOf;
  readonly providers: Providers;
  readonly image: string;
  readonly clock: ClockPort;
  readonly connections: Pick<ConnectionsPort, 'checkNow' | 'holds'>;
  readonly signIns: StartSignIns & SignInQuestions;
  readonly starts: StartGate;
  readonly states: SessionStates;
  readonly stops: SessionStops;
  readonly launches: SessionLaunches;
  readonly readers: Pick<LogReaders, 'start'>;
  readonly uploads: ReplyUploads;
  readonly waitingActions: Pick<WaitingActions, 'carryOutSoon'>;
}

interface Work {
  readonly command: readonly string[];
  readonly isHeld?: boolean;
  readonly saveWith?: () => undefined;
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export class SessionService implements Pick<SessionsForRuns, 'starts' | 'signIns' | 'start' | 'continueWork' | 'archiveSteps'> {
  readonly #parts: ServiceParts;
  readonly #replying = new Locks('other');

  constructor(parts: ServiceParts) {
    this.#parts = parts;
  }

  get starts(): StartGate {
    return this.#parts.starts;
  }

  get signIns(): SignInQuestions {
    return this.#parts.signIns;
  }

  start(session: Session, prompt: string, { source, tags = [], saveWith }: StartOptions): Promise<Session> {
    const { executors, records, states, launches } = this.#parts;
    return this.starts.starting(async () => {
      if (session.state !== 'queued') throw new InvalidValueError('A new session must be queued');
      const command = this.#providerOf(session).buildCommand(prompt, null, session.mode);
      const executor = executors.of(session.node_id);
      const found = await findSource(executor, session, source);
      await this.#checkFreeSpace(session);
      const provisioning = records.sessions.transaction(() => {
        records.sessions.createSession(session, tags);
        saveWith?.(session);
        return states.move(session, 'provisioning');
      });
      try {
        await prepareWorkspace(executor, provisioning, found);
        return await this.#launch(provisioning, { command });
      } catch (error) {
        const current = await launches.failStart(session.id, messageOf(error));
        if (current.state !== 'failed') return current;
        throw error;
      }
    });
  }

  reply(sessionId: string, question: number, text: string, files: readonly ReplyFile[] = []): Promise<Session> {
    return this.starts.starting(() =>
      this.#replying.hold(sessionId, async () => {
        const read = this.#stored(sessionId);
        requireOpenQuestion(read, question);
        this.#conversationOf(read);
        const artifacts = await this.#parts.uploads.write(read, files, (written) => {
          const { records, states } = this.#parts;
          records.sessions.transaction(() => {
            const session = this.#stored(sessionId);
            requireOpenQuestion(session, question);
            for (const artifact of written) records.artifacts.addArtifact(artifact);
            states.event(session, { kind: 'user_reply', payload: { text, files: written.map(pathForTheAgent) } });
          });
        });
        const session = changeSession(this.#stored(sessionId), { recovery: create(Recovery, {}) });
        const prompt = [text, ...artifacts.map(pathForTheAgent)].join('\n');
        return this.#launch(session, { command: this.#resumeCommand(session, prompt) });
      }),
    );
  }

  resumeLimit(sessionId: string): Promise<Session> {
    return this.starts.starting(() => {
      const session = this.#stored(sessionId);
      if (session.paused_limit === null || session.paused_limit.resume_at > this.#parts.clock.now()) {
        throw new InvalidValueError('The session has no expired quota pause');
      }
      const prompt = session.recovery.lost_connections > 0 ? CONTINUE_A_CUT_OFF_ANSWER : CONTINUE;
      return this.#launch(session, { command: this.#resumeCommand(session, prompt), isHeld: true });
    });
  }

  continueWork(session: Session, prompt: string, saveWith: () => undefined): Promise<Session> {
    return this.starts.starting(async () => {
      await this.#checkFreeSpace(session);
      const fresh = changeSession(session, { branch_fetch: null, recovery: create(Recovery, {}) });
      return this.#launch(fresh, { command: this.#resumeCommand(fresh, prompt), saveWith });
    });
  }

  cancel(sessionId: string): Session {
    return this.#carryOut(this.#parts.stops.acceptCancel(sessionId));
  }

  archive(sessionId: string): Session {
    if (this.#stored(sessionId).orchestrator !== null) throw new InvalidValueError('The workflow run archives its own sessions');
    return this.#carryOut(this.#parts.stops.acceptArchive(sessionId));
  }

  archiveSteps(sessionIds: readonly string[], endRun: () => undefined): void {
    for (const id of this.#parts.stops.acceptArchives(sessionIds, endRun)) this.#parts.waitingActions.carryOutSoon(id);
  }

  acknowledgeStop(sessionId: string, number: number): Session {
    const { sessions } = this.#parts.records;
    return sessions.transaction(() => {
      const session = acknowledged(this.#stored(sessionId), number);
      sessions.updateSession(session);
      return session;
    });
  }

  async #launch(session: Session, { command, isHeld = false, saveWith }: Work): Promise<Session> {
    const { executors, projectPlaceOf, image, launches, readers, signIns, connections } = this.#parts;
    const provider = this.#providerOf(session);
    const place = { executor: executors.of(session.node_id), provider, project: projectPlaceOf(session), image };
    const order = await agentOrder(session, command, place);
    let isReached = true;
    const launched = await launches.launch(session, {
      order,
      beforeStart: async () => {
        if (isHeld) isReached = await connections.checkNow(session.provider);
        if (isReached) await signIns.readMark(session);
      },
      mayStart: () => {
        if (isHeld && !(isReached && connections.holds(session.provider))) return false;
        signIns.noteStart(session, { isHeld });
        return true;
      },
      ...(saveWith !== undefined && { saveWith }),
    });
    if (launched.state === 'running' && launched.container_id !== null) readers.start(launched.id, launched.container_id);
    return launched;
  }

  #carryOut({ session, isNew }: Accepted): Session {
    if (isNew) this.#parts.waitingActions.carryOutSoon(session.id);
    return session;
  }

  async #checkFreeSpace({ node_id }: Session): Promise<void> {
    await this.#parts.serverDisk.checkFreeSpace();
    await this.#parts.executors.of(node_id).node.checkFreeSpace();
  }

  #providerOf({ provider }: Session): ProviderPort {
    const found = this.#parts.providers.get(provider);
    if (found === undefined) throw new UnknownProviderError(provider);
    return found;
  }

  #conversationOf(session: Session): { readonly provider: ProviderPort; readonly id: string } {
    if (session.provider_session_id === null) {
      throw new InvalidValueError('The provider has not reported a resumable session ID');
    }
    return { provider: this.#providerOf(session), id: session.provider_session_id };
  }

  #resumeCommand(session: Session, prompt: string): readonly string[] {
    const { provider, id } = this.#conversationOf(session);
    return provider.buildCommand(prompt, id, session.mode);
  }

  #stored(sessionId: string): Session {
    return this.#parts.records.sessions.getSession(sessionId);
  }
}
