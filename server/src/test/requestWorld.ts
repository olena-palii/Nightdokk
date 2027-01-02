import type { RunComments } from '../features/pull-requests/pullRequests.ts';
import { PullRequests } from '../features/pull-requests/pullRequests.ts';
import { SqlitePullRequestRepository } from '../features/pull-requests/repository.ts';
import { SqliteRequestChecksRepository } from '../features/request-checks/repository.ts';
import { RequestChecks } from '../features/request-checks/requestChecks.ts';
import type { Executor, Executors } from '../core/executor.ts';
import type { ToldComment } from '../core/requestComments.ts';
import type { OrchestratorRun } from '../core/run.ts';
import { later } from '../core/time.ts';
import type { Row } from '../database/database.ts';
import { sql } from '../database/sql.ts';
import { PretendGitHub, PretendRemoteGit } from './pretendGitHub.ts';
import { idOf, NOW } from './samples.ts';
import { aRun, storedRuns } from './storedRuns.ts';

export const ONE = 'a'.repeat(40);
export const TWO = 'b'.repeat(40);
export const THREE = 'c'.repeat(40);
const RUN = idOf(2);
export const BRANCH = `nightdokk/${RUN}`;

export class RequestWorld {
  readonly stored = storedRuns();
  readonly database = this.stored.database;
  readonly run = aRun(2, { state: 'running' });
  readonly github = new PretendGitHub();
  readonly git = new PretendRemoteGit();
  readonly logs = new Map<string, string>();
  readonly errors: unknown[] = [];
  readonly told: ToldComment[] = [];
  remoteUrl: () => Promise<string | null> = () => Promise.resolve('https://github.com/someone/project.git');
  stopped = new AbortController();
  requests!: PullRequests;
  checks!: RequestChecks;
  #passed = 0;
  readonly shared = {
    executors: { of: () => this.#executor() } satisfies Executors,
    clock: { now: () => later(NOW, this.#passed) },
    log: { info: () => undefined, warning: () => undefined, error: (...told: unknown[]) => void this.errors.push(told) },
  };

  constructor() {
    this.stored.runs.createRun(this.run);
    this.restart();
  }

  restart(): void {
    const comments: RunComments = {
      hasOpen: () => this.told.length > 0,
      tell: () => this.told,
      sent: () => void this.told.splice(0),
    };
    const logs = {
      write: (_: string, commit: string, lines: Iterable<string>) => Promise.resolve(void this.logs.set(commit, [...lines].join('\n'))),
      read: (_: string, commit: string) => Promise.resolve(this.logs.get(commit) ?? null),
    };
    const { shared } = this;
    this.requests = new PullRequests({ ...shared, comments, repository: new SqlitePullRequestRepository(this.database) });
    this.checks = new RequestChecks({ ...shared, logs, repository: new SqliteRequestChecksRepository(this.database) });
  }

  #executor(): Executor {
    return { github: this.github, remoteGit: this.git, projects: { remoteUrl: () => this.remoteUrl() } } as unknown as Executor;
  }

  pass(seconds: number): void {
    this.#passed += seconds * 1000;
  }

  add(commit: string): void {
    this.requests.add(RUN, commit);
  }

  async tick(): Promise<void> {
    await this.requests.looks.tick(this.stopped.signal);
    await this.checks.looks.tick(this.stopped.signal);
  }

  async after(seconds: number): Promise<void> {
    this.pass(seconds);
    await this.tick();
  }

  setState(state: OrchestratorRun['state']): void {
    this.database.run(sql`UPDATE orchestrator_runs SET state = ${state} WHERE id = ${RUN}`);
  }

  set(fields: ReturnType<typeof sql>): void {
    this.database.run(sql`UPDATE run_pull_requests SET ${fields} WHERE run_id = ${RUN}`);
  }

  row(): unknown[] {
    const { published_commit, number, state, problem } = this.#saved();
    return [published_commit, number, state, problem];
  }

  judged(): unknown[] {
    const { judgement_json, state, problem } = this.#saved();
    const verdict = typeof judgement_json === 'string' ? (JSON.parse(judgement_json) as { verdict: string }).verdict : null;
    return [verdict, state, problem];
  }

  recheck(): unknown[] {
    const { recheck, rerun_commit, conflict_fix } = this.#saved();
    return [recheck, rerun_commit, conflict_fix];
  }

  #saved(): Row {
    const row = this.database.get(sql`
      SELECT published_commit, number, state, problem, judgement_json, recheck, rerun_commit, conflict_fix
      FROM run_pull_requests WHERE run_id = ${RUN}
    `);
    if (row === undefined) throw new Error('The run has no pull request');
    return row;
  }
}
