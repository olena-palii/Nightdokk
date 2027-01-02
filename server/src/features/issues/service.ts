import { NotFoundError } from '../../core/errors.ts';
import { newId } from '../../core/ids.ts';
import type { ClockPort } from '../../core/providers.ts';
import type { Decision, Issue, NewIssue } from './models.ts';
import type { SqliteIssueRepository } from './repository.ts';

export class IssueService {
  readonly #repository: SqliteIssueRepository;
  readonly #clock: ClockPort;

  constructor(repository: SqliteIssueRepository, clock: ClockPort) {
    this.#repository = repository;
    this.#clock = clock;
  }

  listForRun(runId: string): Issue[] {
    this.#requireRun(runId);
    return this.#repository.listForRun(runId);
  }

  addByUser(runId: string, added: NewIssue): Issue {
    this.#requireRun(runId);
    const issue = {
      ...added,
      tags: added.tags ?? [],
      id: newId(),
      run_id: runId,
      source: 'user',
      found_by: null,
      decision: null,
      created_at: this.#clock.now(),
    } satisfies Issue;
    this.#repository.add(issue);
    return issue;
  }

  decide(issueId: string, decision: Decision): Issue {
    const issue = this.#repository.setDecision(issueId, decision);
    if (issue === null) throw new NotFoundError(`Issue ${issueId} does not exist`);
    return issue;
  }

  #requireRun(runId: string): void {
    if (!this.#repository.runExists(runId)) throw new NotFoundError(`Run ${runId} does not exist`);
  }
}
