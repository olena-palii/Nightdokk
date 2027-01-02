import { RepeatedLooks } from '../../app/repeatedLooks.ts';
import type { Executor, Executors } from '../../core/executor.ts';
import type { ForbiddenPhrases } from '../../core/forbidden.ts';
import { repositoryOf } from '../../core/gitHubRepositories.ts';
import type { Log } from '../../core/log.ts';
import type { ClockPort } from '../../core/providers.ts';
import { type Conversation, type GitHubRepository, RemoteError } from '../../core/pullRequests.ts';
import { type AnswerStep, answerStep, areSettled, canBeAnswered, openComments } from '../../core/requestComments.ts';
import { shownAnswer } from './agentAnswers.ts';
import type { SentComment, Watched } from './models.ts';
import type { SqliteRequestCommentsRepository } from './repository.ts';

export interface RequestCommentParts {
  readonly repository: SqliteRequestCommentsRepository;
  readonly executors: Executors;
  readonly phrases: () => Promise<ForbiddenPhrases>;
  readonly clock: ClockPort;
  readonly log: Log;
}

interface Target {
  readonly watched: Watched;
  readonly executor: Executor;
  readonly remote: GitHubRepository;
  readonly read: readonly Conversation[];
  readonly stopped: AbortSignal;
}

const stopsAllAnswers = (error: unknown): boolean =>
  !(error instanceof RemoteError) || error.problem === 'unreachable' || error.problem === 'signed_out';

export class RequestComments {
  readonly #parts: RequestCommentParts;
  readonly looks: RepeatedLooks<Watched>;

  constructor(parts: RequestCommentParts) {
    this.#parts = parts;
    this.looks = new RepeatedLooks(
      {
        what: 'the comments of the pull requests',
        listed: () => parts.repository.watched(),
        keyOf: ({ run }) => run,
        isDue: () => true,
        look: (each, stopped) => this.#look(each, stopped),
      },
      parts.clock,
      parts.log,
    );
  }

  async #look(watched: Watched, stopped: AbortSignal): Promise<void> {
    const { clock, log } = this.#parts;
    this.looks.tryAgainLater(watched, clock.now());
    try {
      await this.#readAndAnswer(watched, stopped);
    } catch (error) {
      if (stopped.aborted) return;
      if (error instanceof RemoteError) log.warning(`The comments of run ${watched.run} wait for GitHub: ${error.message}`);
      else log.error(`The comments of run ${watched.run} were not read`, error);
    }
  }

  async #readAndAnswer(watched: Watched, stopped: AbortSignal): Promise<void> {
    const { repository, executors, clock } = this.#parts;
    const { run, node, number, url } = watched;
    const executor = executors.of(node);
    const remote = repositoryOf(url);
    const read = await executor.github.comments(remote, number, stopped);
    const found = openComments(read, repository.sentIds(run));
    repository.saveOpen(run, found, areSettled(found, clock.now()));
    if (!(await executor.secrets.isReady())) return;
    for (const sent of repository.toAnswer(run)) await this.#tryToAnswer({ watched, executor, remote, read, stopped }, sent);
  }

  async #tryToAnswer(target: Target, sent: SentComment): Promise<void> {
    try {
      await this.#answer(target, sent);
    } catch (error) {
      if (stopsAllAnswers(error)) throw error;
      this.#parts.log.warning(`GitHub refused the answer to comment ${sent.comment}: ${(error as Error).message}`);
    }
  }

  async #answer({ watched, executor, remote, read, stopped }: Target, sent: SentComment): Promise<void> {
    const { repository, phrases, clock } = this.#parts;
    const { key, comment, thread, url } = sent;
    const text = await shownAnswer(executor, sent, phrases);
    const step: AnswerStep = canBeAnswered(read, comment, thread) ? answerStep(read, comment, text !== null) : 'done';
    if (step === 'write') {
      await executor.github.answer(remote, watched.number, { comment, thread, url, text }, stopped);
    } else if (step !== 'done' && thread !== null) {
      await executor.github.setResolved(thread, step === 'resolve', stopped);
    } else {
      repository.saveAnswered(key);
      return;
    }
    this.looks.tryAgainLater(watched, clock.now(), 0);
  }
}
