import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { vi } from 'vitest';
import { AgentStarts } from '../app/agentStarts.ts';
import { CheckLogFiles } from '../app/checkLogs.ts';
import { ServerStartGate } from '../app/startGate.ts';
import type { Executor, Place, ProjectPlace } from '../core/executor.ts';
import type { OrchestratorRun } from '../core/run.ts';
import { type RunStage, stage } from '../core/runStages.ts';
import { later } from '../core/time.ts';
import { sql } from '../database/sql.ts';
import { LocalChecks } from '../features/local-checks/localChecks.ts';
import { SqliteCheckRepository } from '../features/local-checks/repository.ts';
import { PretendContainers } from './pretendContainers.ts';
import { pretendWaiting } from './pretendWaiting.ts';
import { git, repository, startedNode } from './realExecutor.ts';
import { ID, idOf, NOW } from './samples.ts';
import { aRun, storedRuns } from './storedRuns.ts';
import { temporaryFolder } from './storedSession.ts';

export const COMMIT = 'a'.repeat(40);
export const RUN = idOf(2);
const HOME = '/projects/demo';

type GitParts = Pick<Executor, 'files' | 'workspaces' | 'projects'>;

export class CheckWorld {
  readonly stored = storedRuns();
  readonly podman = new PretendContainers();
  readonly starts = new ServerStartGate();
  readonly logs = new CheckLogFiles(temporaryFolder());
  readonly inUse = new Set<string>();
  readonly jobs: Promise<void>[] = [];
  readonly log = { info: vi.fn(), warning: vi.fn(), error: vi.fn() };
  readonly nodes = new Set<string>();
  lines: readonly string[] = ['all green'];
  exitCode: number | null = null;
  manifests: readonly string[] = [];
  passed = 0;
  asleep = 0;
  beforeEnd: () => Promise<unknown> = () => Promise.resolve();
  parts: GitParts & Partial<Pick<Executor, 'containers'>>;
  checks = this.restart();

  constructor() {
    this.parts = this.#pretendParts();
    this.addRun(2);
  }

  get calls(): string[] {
    return this.podman.calls;
  }

  addRun(number: number, fields: Partial<OrchestratorRun> = {}): void {
    this.stored.runs.createRun(aRun(number, { state: 'running', ...fields }));
  }

  cancel(run = RUN): void {
    this.stored.database.run(sql`UPDATE orchestrator_runs SET state = 'cancelled' WHERE id = ${run}`);
  }

  handOver(commit = COMMIT, run = RUN): void {
    this.stored.runs.recordHead(run, commit, { handedOver: true });
  }

  repositoryOf(home = HOME): SqliteCheckRepository {
    return new SqliteCheckRepository(this.stored.database, home);
  }

  restart({ home = HOME, timeLimitMs }: { home?: string; timeLimitMs?: number } = {}): LocalChecks {
    this.checks = new LocalChecks({
      repository: this.repositoryOf(home),
      executors: { of: (node) => this.#executor(node) },
      nodeId: idOf(7),
      image: 'test-image',
      starts: this.starts,
      agentStarts: new AgentStarts(this.log, pretendWaiting()),
      inUse: { using: (owner, work) => this.#using(owner, work) },
      logs: this.logs,
      clock: { now: () => later(NOW, this.passed), awakeSeconds: () => (this.passed - this.asleep) / 1000 },
      spawn: (work) => void this.jobs.push(Promise.resolve().then(work)),
      log: this.log,
      ...(timeLimitMs === undefined ? {} : { timeLimitMs }),
    });
    return this.checks;
  }

  async tick(milliseconds = 0): Promise<void> {
    this.passed += milliseconds;
    await this.checks.tick();
    await Promise.all(this.jobs);
  }

  stage(run = RUN): RunStage {
    return stage(this.stored.runs.runFacts(run));
  }

  verdicts(): unknown[] {
    const rows = this.stored.database.all(sql`SELECT run_id, commit_sha, checks_passed FROM run_commits ORDER BY rowid`);
    return rows.map(({ run_id, commit_sha, checks_passed }) => [run_id, commit_sha, checks_passed]);
  }

  errors(): unknown[] {
    return this.log.error.mock.calls.map(([message]) => message as unknown);
  }

  endsWhenStopped(): Promise<undefined> {
    const reading = Promise.withResolvers<undefined>();
    const stopped = Promise.withResolvers<undefined>();
    const pause = this.podman.pause;
    this.podman.pause = async (label, arrives) => {
      const outcome = await pause(label, arrives);
      if (label.startsWith('stop') && outcome === 'works') stopped.resolve(undefined);
      return outcome;
    };
    this.beforeEnd = () => {
      reading.resolve(undefined);
      return stopped.promise;
    };
    return reading.promise;
  }

  async #using<T>(owner: string, work: () => Promise<T>): Promise<T> {
    this.inUse.add(owner);
    try {
      return await work();
    } finally {
      this.inUse.delete(owner);
    }
  }

  #executor(node: string): Executor {
    this.nodes.add(node);
    const { containers } = this.podman.executors().of(node);
    const more: Partial<Executor['containers']> = {
      readLines: ({ container }) => this.#read(container),
      inspect: (id) =>
        this.podman.call(`inspect ${id}`, () => {
          const found = this.podman.all.get(id);
          if (found === undefined) throw new Error(`No container ${id}`);
          return { ...found, exit_code: this.exitCode };
        }),
      remove: (id) => this.podman.call(`remove ${id}`, () => void this.podman.all.delete(id)),
    };
    return { containers: { ...containers, ...more }, ...this.parts } as Executor;
  }

  async *#read(container: string): AsyncGenerator<string> {
    await this.podman.call(`read ${container}`, () => undefined);
    for (const line of this.lines) yield `${line}\n`;
    await this.beforeEnd();
  }

  #pretendParts(): GitParts {
    const called = (label: string) => this.podman.call(label, () => undefined);
    return {
      files: {
        startCheck: () => called('start check'),
        createCheckArtifacts: () => called('create artifacts'),
        deleteCheck: () => called('delete check'),
      },
      workspaces: {
        cloneCommit: ({ project, commit, workspace }: { project: ProjectPlace; commit: string; workspace: Place }) =>
          called(`clone ${commit} of ${project.id} ${project.folder} into ${workspace.kind}`),
      },
      projects: { manifestNames: () => Promise.resolve([...this.manifests]) },
    } as unknown as GitParts;
  }
}

interface CheckedOut {
  readonly commit: string;
  readonly files: readonly string[];
}

export async function worldWithGit({ isPodmanReal = false } = {}) {
  const world = new CheckWorld();
  const node = await startedNode(idOf(7));
  const folder = repository();
  await node.projects.setFolder({ id: ID, folder, worktrees: null });
  const { files, workspaces, projects, containers } = node;
  world.parts = { files, workspaces, projects, ...(isPodmanReal ? { containers } : {}) };
  const checkedOut: CheckedOut[] = [];
  world.podman.pause = (label) => {
    if (label !== 'create') return Promise.resolve('works');
    const checks = path.join(node.data, 'sessions', 'checks');
    for (const check of readdirSync(checks)) {
      const workspace = path.join(checks, check, 'workspace');
      checkedOut.push({ commit: git(workspace, 'rev-parse', 'HEAD'), files: readdirSync(workspace) });
    }
    return Promise.resolve('works');
  };
  const commitOnBranch = (files: Readonly<Record<string, string>>): string => {
    git(folder, 'checkout', '-q', '-b', 'agent');
    for (const [name, text] of Object.entries(files)) writeFileSync(path.join(folder, name), text);
    git(folder, 'add', '.');
    git(folder, 'commit', '-q', '-m', 'agent work');
    const commit = git(folder, 'rev-parse', 'HEAD');
    git(folder, 'checkout', '-q', 'main');
    return commit;
  };
  return { world, folder, checkedOut, commitOnBranch };
}

export function harmfulGitSettings(): { leftBehind: () => string[]; forget: () => void } {
  const folder = temporaryFolder();
  const traces = path.join(folder, 'traces');
  const hooks = path.join(folder, 'hooks');
  mkdirSync(traces);
  mkdirSync(hooks);
  writeFileSync(path.join(hooks, 'post-checkout'), `#!/bin/sh\ntouch '${path.join(traces, 'hooked')}'\n`, { mode: 0o755 });
  const settings = path.join(folder, 'gitconfig');
  const smudge = `touch ${path.join(traces, 'smudged')}; cat`;
  writeFileSync(settings, `[core]\n\thooksPath = ${hooks}\n[filter "evil"]\n\tsmudge = "${smudge}"\n`);
  vi.stubEnv('GIT_CONFIG_GLOBAL', settings);
  const leftBehind = (): string[] => readdirSync(traces);
  return { leftBehind, forget: () => leftBehind().forEach((name) => rmSync(path.join(traces, name))) };
}
