import { NodeUnavailableError, NotFoundError } from '../core/errors.ts';
import type { Executors } from '../core/executor.ts';
import { Locks } from '../core/lock.ts';
import type { Log } from '../core/log.ts';
import { create } from '../core/model.ts';
import { type ClockPort, type ProviderEvent, type Providers, StartRefusedError } from '../core/providers.ts';
import type { ResumeProblem, Session } from '../core/session.ts';
import { shownSignIn } from '../core/signIns.ts';
import { pauseEnds, showsOverload, showsWork } from '../core/startPace.ts';
import { QueueHold, type SignIn, type SignInRepositoryPort, type StartAnswer } from '../core/starts.ts';
import type { Time } from '../core/time.ts';
import type { SignInQuestions } from './sessions.ts';

const SIGNED_OUT: ResumeProblem = { kind: 'signed_out', error: 'The provider is signed out' };
const OVERLOADED: ResumeProblem = { kind: 'overloaded', error: 'The provider is overloaded' };

const PROBLEMS: Readonly<Record<StartAnswer, ResumeProblem | null>> = {
  may_start: null,
  after_an_overload: OVERLOADED,
  needs_sign_in: SIGNED_OUT,
  after_the_try: SIGNED_OUT,
};

export function noteOutput(signIns: SignInRepositoryPort, session: Session, events: readonly ProviderEvent[], now: Time): void {
  const { id, provider } = session;
  const works = shownSignIn(events);
  if (works !== null) signIns.noteShown(id, provider, works);
  if (showsWork(events)) signIns.noteWork(id, provider);
  else if (showsOverload(events)) signIns.noteOverload(id, provider, now);
}

interface SignInParts {
  readonly repository: SignInRepositoryPort;
  readonly executors: Executors;
  readonly providers: Providers;
  readonly clock: ClockPort;
  readonly log: Log;
}

export class SignIns implements SignInQuestions {
  readonly #parts: SignInParts;
  readonly #stored = new Map<string, string>();
  readonly #reported = new Set<string>();
  readonly #reading = new Locks('other');

  constructor(parts: SignInParts) {
    this.#parts = parts;
  }

  listSignIns(): SignIn[] {
    const { providers, repository } = this.#parts;
    return [...providers.keys()].sort().map((provider) => repository.getSignIn(provider));
  }

  tryAgain(provider: string): SignIn {
    const { providers, repository } = this.#parts;
    if (!providers.has(provider)) throw new NotFoundError(`Nightdokk has no provider ${provider}`);
    repository.noteSignIn(provider);
    return repository.getSignIn(provider);
  }

  mayStart(provider: string, sessionId: string | null): boolean {
    return this.#answer(provider, sessionId) === 'may_start';
  }

  resumeHold({ provider, id }: Session): ResumeProblem | null {
    return PROBLEMS[this.#answer(provider, id)];
  }

  queueHold(provider: string, sessionId: string | null): QueueHold | null {
    const { repository, clock } = this.#parts;
    switch (this.#answer(provider, sessionId)) {
      case 'may_start':
        return null;
      case 'needs_sign_in': {
        const message = `Signed out of ${provider}. Sign in: npm run auth:${provider}`;
        return create(QueueHold, { kind: 'signed_out', provider, message });
      }
      case 'after_the_try': {
        const message = `After a sign-in to ${provider}, one run tries it before the others start`;
        return create(QueueHold, { kind: 'signed_out', provider, message });
      }
      case 'after_an_overload': {
        const message = `After an overload of ${provider}, fewer runs start at once`;
        const until = pauseEnds(repository.getPace(provider), clock.now());
        return create(QueueHold, { kind: 'overloaded', provider, message, until });
      }
    }
  }

  async readMark({ node_id, provider }: Session): Promise<void> {
    await this.#saveMark(node_id, provider);
  }

  noteStart({ id, provider }: Session, { isHeld }: { isHeld: boolean }): void {
    const { repository, clock } = this.#parts;
    if (!isHeld) {
      repository.noteStart(id, provider);
      return;
    }
    const problem = PROBLEMS[repository.noteHeldStart(id, provider, clock.now())];
    if (problem !== null) throw new StartRefusedError(problem);
  }

  async readMarks(nodeId: string): Promise<void> {
    for (const provider of this.#parts.providers.keys()) {
      try {
        await this.#saveMark(nodeId, provider);
      } catch (error) {
        this.#parts.log.error(`The mark of a sign-in to ${provider} could not be saved`, error);
      }
    }
  }

  #answer(provider: string, sessionId: string | null): StartAnswer {
    return this.#parts.repository.answerStart(provider, sessionId, this.#parts.clock.now());
  }

  #saveMark(nodeId: string, provider: string): Promise<void> {
    const key = `${nodeId}/${provider}`;
    return this.#reading.hold(key, async () => {
      const mark = await this.#mark(nodeId, provider, key);
      if (mark === null || mark === '' || mark === this.#stored.get(key)) return;
      this.#parts.repository.noteMark(provider, mark);
      this.#stored.set(key, mark);
    });
  }

  async #mark(nodeId: string, provider: string, key: string): Promise<string | null> {
    try {
      const mark = await this.#parts.executors.of(nodeId).node.signInMark(provider);
      this.#reported.delete(key);
      return mark;
    } catch (error) {
      if (error instanceof NodeUnavailableError) return null;
      if (!this.#reported.has(key)) this.#parts.log.error(`The mark of a sign-in to ${provider} is tried again`, error);
      this.#reported.add(key);
      return null;
    }
  }
}
