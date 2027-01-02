import { InvalidValueError } from '../../core/errors.ts';
import type { ClockPort } from '../../core/providers.ts';
import type { SqliteRequestAnswersRepository } from './repository.ts';

function refuseUnless(isDone: boolean, otherwise: string): void {
  if (!isDone) throw new InvalidValueError(otherwise);
}

export class RequestAnswers {
  readonly #repository: SqliteRequestAnswersRepository;
  readonly #clock: ClockPort;

  constructor(repository: SqliteRequestAnswersRepository, clock: ClockPort) {
    this.#repository = repository;
    this.#clock = clock;
  }

  approve(runId: string, commit: string): void {
    refuseUnless(
      this.#repository.approve(runId, commit, this.#clock.now()),
      'This commit cannot be merged now, for example because somebody has just written a comment. Look at the run again',
    );
  }

  continueWithoutChecks(runId: string, commit: string): void {
    refuseUnless(this.#repository.continueWithoutChecks(runId, commit), 'The run does not ask about the checks of this commit any more');
  }

  fixConflict(runId: string, commit: string): void {
    refuseUnless(this.#repository.fixConflict(runId, commit), 'The run has no conflict that waits for you now');
  }

  checkAgain(runId: string, commit: string): void {
    refuseUnless(this.#repository.checkAgain(runId, commit), 'The checks of this commit cannot be started again now');
  }
}
