import { PullRequests } from '../features/pull-requests/pullRequests.ts';
import { SqlitePullRequestRepository } from '../features/pull-requests/repository.ts';
import { SqliteRequestChecksRepository } from '../features/request-checks/repository.ts';
import { RequestChecks } from '../features/request-checks/requestChecks.ts';
import { SqliteRequestCommentsRepository } from '../features/request-comments/repository.ts';
import { RequestComments } from '../features/request-comments/requestComments.ts';
import type { Executor, Executors, ProjectPlace } from '../core/executor.ts';
import { ForbiddenPhrases } from '../core/forbidden.ts';
import type { OrchestratorRun } from '../core/run.ts';
import { later } from '../core/time.ts';
import type { Row } from '../database/database.ts';
import { sql } from '../database/sql.ts';
import { PretendAnswerFiles, PretendSearch } from './pretendAnswers.ts';
import { PretendGitHub, PretendRemoteGit } from './pretendGitHub.ts';
import { idOf, NOW } from './samples.ts';
import { aRun, aStep, storedRuns } from './storedRuns.ts';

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
  readonly warnings: string[] = [];
  readonly files = new PretendAnswerFiles();
  readonly secrets = new PretendSearch();
  readonly comments = new SqliteRequestCommentsRepository(this.database);
  phrases = () => Promise.resolve(new ForbiddenPhrases([]));
  remoteUrl: (project: ProjectPlace) => Promise<string | null> = () => Promise.resolve('https://github.com/someone/project.git');
  readonly nodes: string[] = [];
  stopped = new AbortController();
  requests!: PullRequests;
  checks!: RequestChecks;
  reviews!: RequestComments;
  #passed = 0;
  readonly shared = {
    executors: { of: (node) => this.#executor(node) } satisfies Executors,
    clock: { now: () => later(NOW, this.#passed) },
    log: {
      info: () => undefined,
      warning: (told: string) => void this.warnings.push(told),
      error: (...told: unknown[]) => void this.errors.push(told),
    },
  };
  #steps = 10;

  constructor() {
    this.stored.runs.createRun(this.run);
    this.restart();
  }

  restart(): void {
    const { shared, comments } = this;
    this.github.now = shared.clock.now;
    const logs = {
      write: (_: string, commit: string, lines: Iterable<string>) => Promise.resolve(void this.logs.set(commit, [...lines].join('\n'))),
      read: (_: string, commit: string) => Promise.resolve(this.logs.get(commit) ?? null),
    };
    this.requests = new PullRequests({ ...shared, comments, repository: new SqlitePullRequestRepository(this.database) });
    this.checks = new RequestChecks({ ...shared, logs, repository: new SqliteRequestChecksRepository(this.database) });
    this.reviews = new RequestComments({ ...shared, repository: comments, phrases: () => this.phrases() });
  }

  #executor(node: string): Executor {
    this.nodes.push(node);
    const { github, git: remoteGit, files, secrets } = this;
    const projects = { remoteUrl: (project: ProjectPlace) => this.remoteUrl(project) };
    return { github, remoteGit, files, secrets, projects } as unknown as Executor;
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
    await this.reviews.looks.tick(this.stopped.signal);
  }

  async after(seconds: number): Promise<void> {
    this.pass(seconds);
    await this.tick();
  }

  work(head: string): string {
    this.#steps += 1;
    const branch_fetch = { kind: 'fetched' as const, at: NOW, head };
    const session = aStep(this.#steps, 2, { state: 'completed', branch_fetch });
    this.stored.sessions.createSession(session);
    return session.id;
  }

  comment(text: string): void {
    const url = 'https://example.test/C1';
    this.comments.saveOpen(RUN, [{ id: 'C1', thread: null, url, place: null, text, at: NOW }], true);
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
