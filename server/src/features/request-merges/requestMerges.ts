import { RepeatedLooks } from '../../app/repeatedLooks.ts';
import type { Executors } from '../../core/executor.ts';
import { repositoryOf } from '../../core/gitHubRepositories.ts';
import type { Log } from '../../core/log.ts';
import type { ClockPort } from '../../core/providers.ts';
import { RemoteError } from '../../core/pullRequests.ts';
import { mergeStep, whyNotMerged } from '../../core/requestMerges.ts';
import { millisecondsBetween } from '../../core/time.ts';
import type { Approval } from './models.ts';
import type { SqliteRequestMergesRepository } from './repository.ts';

const ASK_AGAIN_MS = 10_000;

export interface RequestMergeParts {
  readonly repository: SqliteRequestMergesRepository;
  readonly executors: Executors;
  readonly clock: ClockPort;
  readonly log: Log;
}

export class RequestMerges {
  readonly #parts: RequestMergeParts;
  readonly looks: RepeatedLooks<Approval>;

  constructor(parts: RequestMergeParts) {
    this.#parts = parts;
    this.looks = new RepeatedLooks<Approval>(
      {
        what: 'the approved pull requests',
        listed: () => parts.repository.approvals(),
        keyOf: ({ run, commit }) => `${run} ${commit}`,
        look: (each, stopped) => this.#look(each, stopped),
      },
      parts,
    );
  }

  async #look(approval: Approval, stopped: AbortSignal): Promise<void> {
    const { clock, log } = this.#parts;
    this.looks.tryAgainLater(approval, clock.now(), ASK_AGAIN_MS);
    try {
      await this.#merge(approval, stopped);
    } catch (error) {
      if (stopped.aborted) return;
      this.looks.tryAgainLater(approval, clock.now());
      if (error instanceof RemoteError) this.#saveProblem(approval, error);
      else log.error(`The pull request of run ${approval.run} was not merged`, error);
    }
  }

  #saveProblem(approval: Approval, { problem, message }: RemoteError): void {
    const { repository } = this.#parts;
    if (problem === 'unreachable' || problem === 'signed_out') repository.saveWaiting(approval, message);
    else repository.saveRefused(approval, message);
  }

  async #merge(approval: Approval, stopped: AbortSignal): Promise<void> {
    const { repository, executors, clock } = this.#parts;
    const { node, url, number, commit, waiting_since } = approval;
    const { github } = executors.of(node);
    const remote = repositoryOf(url);
    const reading = await github.read(remote, number, stopped);
    if (reading.state !== 'open') {
      repository.saveEnded(approval, reading);
      return;
    }
    const step = mergeStep(reading, approval, millisecondsBetween(waiting_since, clock.now()));
    if (step === 'look_again') repository.end(approval, whyNotMerged(reading, commit));
    if (step !== 'merge' || !repository.saveSending(approval)) {
      repository.saveNotSent(approval);
      return;
    }
    const title = `${reading.title} (#${String(number)})`;
    repository.saveMerged(approval, await github.merge(remote, { number, commit, title }, stopped));
  }
}
