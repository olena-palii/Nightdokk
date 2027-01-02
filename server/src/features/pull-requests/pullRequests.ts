import { isDeepStrictEqual } from 'node:util';
import { RepeatedLooks } from '../../app/repeatedLooks.ts';
import type { RunPullRequestsPort } from '../../app/runs.ts';
import { InvalidValueError, VcsError } from '../../core/errors.ts';
import type { Executor, Executors, ProjectPlace } from '../../core/executor.ts';
import { repositoryOfRemote, repositoryUrl } from '../../core/gitHubRepositories.ts';
import type { Log } from '../../core/log.ts';
import type { ClockPort } from '../../core/providers.ts';
import { type GitHubRepository, type PullRequest, type PullRequestFacts, RemoteError } from '../../core/pullRequests.ts';
import { commentsRemark, type ToldComment } from '../../core/requestComments.ts';
import { bodyFrom, conflictRemark, titleFrom } from '../../core/requestTexts.ts';
import type { OrchestratorRun } from '../../core/run.ts';
import type { Publication, SavedRequest } from './models.ts';
import type { SqlitePullRequestRepository } from './repository.ts';

export interface RunComments {
  hasOpen(runId: string): boolean;
  tell(runId: string): readonly ToldComment[];
  sent(runId: string): void;
}

export interface PullRequestParts {
  readonly repository: SqlitePullRequestRepository;
  readonly executors: Executors;
  readonly comments: RunComments;
  readonly clock: ClockPort;
  readonly log: Log;
}

interface Target {
  readonly publication: Publication;
  readonly executor: Executor;
  readonly remote: GitHubRepository;
  readonly stopped: AbortSignal;
}

const copyOf = (project: string): ProjectPlace => ({ id: project, folder: 'copy' });
const hasConflict = ({ judgement }: SavedRequest): boolean => judgement?.conflict === true;
const hasEnded = (found: PullRequest): boolean => found.state !== 'open';

export class PullRequests implements RunPullRequestsPort {
  readonly #parts: PullRequestParts;
  readonly looks: RepeatedLooks<Publication>;

  constructor(parts: PullRequestParts) {
    this.#parts = parts;
    const looked = {
      what: 'the pull requests',
      listed: () => parts.repository.unfinished(),
      keyOf: ({ run, commit, cancelled }: Publication) => `${run} ${commit} ${String(cancelled)}`,
      isDue: () => true,
      look: (each: Publication, stopped: AbortSignal) => this.#look(each, stopped),
    };
    this.looks = new RepeatedLooks(looked, parts.clock, parts.log);
  }

  async facts(run: OrchestratorRun, head: string | null): Promise<PullRequestFacts | null> {
    const { repository, executors, comments } = this.#parts;
    const before = repository.requestOf(run.id);
    if (before === null) return null;
    const isAsked = before.wanted === null && head !== null;
    const hasWork = isAsked && (await executors.of(run.node_id).remoteGit.hasWork(copyOf(run.project_id), head, before.base));
    const saved = repository.requestOf(run.id) ?? before;
    return {
      state: saved.state,
      wanted: saved.wanted,
      has_work: saved.wanted !== null || hasWork,
      has_conflict: head === saved.wanted && hasConflict(saved),
      may_fix_conflict: saved.may_fix_conflict,
      has_comments: comments.hasOpen(run.id),
      is_merging: saved.is_merging,
    };
  }

  async remarks(run: OrchestratorRun, sessionId: string): Promise<string[]> {
    const { repository, executors, comments } = this.#parts;
    const saved = repository.requestOf(run.id);
    const told = comments.tell(run.id);
    const remarks = told.length > 0 ? [commentsRemark(told)] : [];
    if (saved === null || saved.wanted === null || !hasConflict(saved)) return remarks;
    const name = `newest-base-${saved.wanted.slice(0, 12)}.bundle`;
    const order = { project: run.project_id, base: saved.base, known: saved.wanted, session: sessionId, name };
    const isNew = await executors.of(run.node_id).remoteGit.writeNewestBase(order);
    return [conflictRemark(saved.base, isNew ? `/artifacts/${name}` : null), ...remarks];
  }

  add(runId: string, commit: string): void {
    this.#parts.repository.add(runId, commit);
  }

  sentBack(runId: string): void {
    this.#parts.comments.sent(runId);
    this.#parts.repository.forgetConflictFix(runId);
    this.#parts.repository.dropApproval(runId);
  }

  stopMerge(runId: string): void {
    this.#parts.repository.stopMerge(runId);
  }

  async #look(publication: Publication, stopped: AbortSignal): Promise<void> {
    const { repository, clock, log } = this.#parts;
    this.looks.tryAgainLater(publication, clock.now());
    try {
      await this.#publish(publication, stopped);
    } catch (error) {
      if (stopped.aborted) return;
      const { run, commit } = publication;
      if (error instanceof RemoteError || error instanceof VcsError) repository.saveProblem(run, commit, error);
      else log.error(`The pull request of run ${run} was not changed`, error);
    }
  }

  async #publish(publication: Publication, stopped: AbortSignal): Promise<void> {
    const { repository, executors, clock } = this.#parts;
    const { run, node, project, branch, url, cancelled } = publication;
    const executor = executors.of(node);
    const remote = repositoryOfRemote(await executor.projects.remoteUrl(copyOf(project)));
    const target = { publication, executor, remote, stopped };
    const found = await executor.github.find(remote, branch, stopped);
    if (found === null && url !== null) {
      throw new RemoteError('elsewhere', `${url} is not a pull request of ${remote.owner}/${remote.name}`);
    }
    if (cancelled || (found !== null && hasEnded(found))) {
      repository.saveEnded(run, await this.#closed(found, target));
      return;
    }
    if (!this.#isCurrent(publication)) return;
    await this.#push(target);
    if (found === null && !this.#isCurrent(publication)) return;
    repository.savePublished(publication, found ?? (await this.#open(target)), clock.now());
  }

  async #closed(found: PullRequest | null, { executor, remote, stopped }: Target): Promise<PullRequest | null> {
    return found === null || hasEnded(found) ? found : executor.github.close(remote, found.number, stopped);
  }

  #isCurrent(publication: Publication): boolean {
    return this.#parts.repository.unfinished().some((each) => isDeepStrictEqual(each, publication));
  }

  async #push({ publication: { project, branch, commit }, executor, remote, stopped }: Target): Promise<void> {
    const order = { project: copyOf(project), url: repositoryUrl(remote), branch, commit };
    if (await executor.remoteGit.push(order, stopped)) return;
    throw new RemoteError('branch_moved', `The branch ${branch} on GitHub has a commit that the newest work lacks`);
  }

  async #open({ publication, executor, remote, stopped }: Target): Promise<PullRequest> {
    const { project, commit, branch, base } = publication;
    const subjects = await executor.remoteGit.newSubjects(copyOf(project), commit);
    return executor.github.open(remote, { branch, base, title: titleFrom(subjects), body: bodyFrom(subjects) }, stopped);
  }
}

export const noPullRequests: RunPullRequestsPort = {
  facts: () => Promise.resolve(null),
  remarks: () => Promise.resolve([]),
  add: (runId, commit) => {
    throw new InvalidValueError(`Run ${runId} has no pull request, so ${commit} cannot be published`);
  },
  sentBack: () => undefined,
  stopMerge: () => undefined,
};
