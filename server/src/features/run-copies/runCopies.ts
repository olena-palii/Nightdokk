import { type BackgroundJob, guarded, repeat } from '../../app/background.ts';
import type { RunSources } from '../../app/runs.ts';
import { ExecutorFailedError, NodeUnavailableError, VcsError } from '../../core/errors.ts';
import type { Executors, ProjectPlace } from '../../core/executor.ts';
import { gitHubRepository, repositoryUrl } from '../../core/gitHubRepositories.ts';
import type { Log } from '../../core/log.ts';
import { create } from '../../core/model.ts';
import type { ClockPort } from '../../core/providers.ts';
import { type GitHubRepository, RemoteError } from '../../core/pullRequests.ts';
import type { OrchestratorRun } from '../../core/run.ts';
import { QueueHold } from '../../core/starts.ts';
import { later, type Time } from '../../core/time.ts';
import type { RunStart } from './models.ts';
import type { SqliteRunCopyRepository } from './repository.ts';

const LOOK_MS = 1000;
const MINUTE = 60_000;
const FETCH_AGAIN_MS = 4 * MINUTE;
const TOO_OLD_MS = 10 * MINUTE;
const TRY_AGAIN_MS = MINUTE;
const FETCHING = 'The newest project is being fetched from GitHub';
const MOVED = 'The origin of the project is not on GitHub any more. Set it back, or cancel this run and start a new one';

export interface RunCopyParts {
  readonly repository: SqliteRunCopyRepository;
  readonly executors: Executors;
  readonly clock: ClockPort;
  readonly log: Log;
}

interface Problem {
  readonly message: string;
  readonly retry_at: Time;
}

const held = (message: string): QueueHold => create(QueueHold, { kind: 'github', message });

export const noCopies: RunSources = { folderOf: () => Promise.resolve('owner') };

type ErrorKind = abstract new (...args: never) => Error;

const isFresh = (fetchedAt: Time | null, milliseconds: number, now: Time): boolean =>
  fetchedAt !== null && now < later(fetchedAt, milliseconds);

type Place = Pick<RunStart, 'node' | 'project'>;

const keyOf = ({ node, project }: Place): string => `${node} ${project}`;

export class RunCopies implements RunSources, BackgroundJob {
  readonly #parts: RunCopyParts;
  readonly #problems = new Map<string, Problem>();

  constructor(parts: RunCopyParts) {
    this.#parts = parts;
  }

  async folderOf(run: OrchestratorRun): Promise<ProjectPlace['folder'] | QueueHold> {
    if (this.#startOf(run.id) === undefined) return this.#parts.repository.hasCopy(run.id) ? 'copy' : 'owner';
    const place = { node: run.node_id, project: run.project_id };
    try {
      const remote = await this.#repositoryOf(place);
      const fetchedAt = this.#startOf(run.id)?.fetched_at ?? null;
      if (remote === null) return fetchedAt === null ? 'owner' : held(MOVED);
      return isFresh(fetchedAt, TOO_OLD_MS, this.#parts.clock.now()) ? 'copy' : this.#holdOf(place);
    } catch (error) {
      if (error instanceof NodeUnavailableError) return held(error.message);
      throw error;
    }
  }

  async run(stopped: AbortSignal): Promise<void> {
    await repeat(LOOK_MS, stopped, () =>
      guarded(this.#parts.log, () => this.tick(stopped), 'The copies of the projects could not be looked at'),
    );
  }

  async tick(stopped: AbortSignal): Promise<void> {
    const { repository, clock } = this.#parts;
    const now = clock.now();
    const fetched = new Set<string>();
    for (const start of repository.starts()) {
      if (stopped.aborted) return;
      if (!this.#isDue(start, now, fetched)) continue;
      if (!fetched.has(keyOf(start)) && !(await this.#fetch(start, stopped))) continue;
      fetched.add(keyOf(start));
      repository.saveFetched(start.run, clock.now());
    }
  }

  #isDue(start: RunStart, now: Time, fetched: ReadonlySet<string>): boolean {
    if (isFresh(start.fetched_at, FETCH_AGAIN_MS, now)) return false;
    return fetched.has(keyOf(start)) || (this.#problems.get(keyOf(start))?.retry_at ?? now) <= now;
  }

  #holdOf(place: Place): QueueHold {
    return held(this.#problems.get(keyOf(place))?.message ?? FETCHING);
  }

  #startOf(runId: string): RunStart | undefined {
    return this.#parts.repository.starts().find(({ run }) => run === runId);
  }

  async #repositoryOf({ node, project }: Place): Promise<GitHubRepository | null> {
    return gitHubRepository(await this.#parts.executors.of(node).projects.remoteUrl({ id: project, folder: 'owner' }));
  }

  async #fetch(start: RunStart, stopped: AbortSignal): Promise<boolean> {
    try {
      return await this.#refresh(start, stopped);
    } catch (error) {
      if (stopped.aborted) return false;
      throw error;
    }
  }

  async #refresh({ run, node, project, base }: RunStart, stopped: AbortSignal): Promise<boolean> {
    const key = keyOf({ node, project });
    return this.#noting(key, [NodeUnavailableError], async () => {
      const remote = await this.#repositoryOf({ node, project });
      if (remote === null) return false;
      return this.#noting(key, [RemoteError, VcsError, ExecutorFailedError], async () => {
        const { github, remoteGit } = this.#parts.executors.of(node);
        await github.find(remote, `nightdokk/${run}`, stopped);
        await remoteGit.refreshCopy({ project, url: repositoryUrl(remote), base }, stopped);
        this.#problems.delete(key);
        return true;
      });
    });
  }

  async #noting(key: string, kinds: readonly ErrorKind[], work: () => Promise<boolean>): Promise<boolean> {
    try {
      return await work();
    } catch (error) {
      if (!(error instanceof Error) || !kinds.some((kind) => error instanceof kind)) throw error;
      this.#problems.set(key, { message: error.message, retry_at: later(this.#parts.clock.now(), TRY_AGAIN_MS) });
      return false;
    }
  }
}
