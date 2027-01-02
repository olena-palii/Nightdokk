import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { vi } from 'vitest';
import { BranchFetches } from '../app/branchFetches.ts';
import { LogArchive } from '../app/logArchive.ts';
import { Retention } from '../app/retention.ts';
import { BranchMovedError, NodeUnavailableError, VcsError } from '../core/errors.ts';
import type { AddedText, Executor, Executors, FoundSecret, Place, ProjectPlace } from '../core/executor.ts';
import type { Session } from '../core/session.ts';
import { workspaceId } from '../core/session.ts';
import { DailyBackups } from '../database/backups.ts';
import { SqliteRetentionRepository } from '../database/retention.ts';
import { ID } from './samples.ts';
import { aWorld, SessionWorld } from './sessionWorld.ts';
import { temporaryFolder } from './storedSession.ts';

export const FIRST = 'a'.repeat(40);
export const LATER = 'b'.repeat(40);

interface Clone {
  head: string;
  texts: AddedText[];
  secrets: FoundSecret[];
}

export class PretendClones {
  readonly all = new Map<string, Clone>();
  readonly projectHeads: string[] = [];
  readonly folders: ProjectPlace[] = [];
  readonly artifacts = new Set<string>();
  problem: string | null = null;
  isSearchReady = true;
  refusesToRemove = false;
  afterLook: (clone: Clone) => void = () => undefined;
  real: Pick<Executor, 'workspaces' | 'secrets' | 'files'> | null = null;
  readonly downNodes = new Set<string>();

  add(id: string): Clone {
    const clone = { head: FIRST, texts: [], secrets: [] };
    this.all.set(id, clone);
    return clone;
  }

  #at({ id }: Place): Clone {
    const found = this.all.get(id);
    if (found === undefined) throw new VcsError(`No clone ${id}`);
    return found;
  }

  #read<T>(workspace: Place, answer: (clone: Clone) => T): T {
    const clone = this.#at(workspace);
    const answered = answer(clone);
    this.afterLook(clone);
    return answered;
  }

  executor(executor: Executor, nodeId: string): Executor {
    if (this.real !== null) {
      const { workspaces, secrets, files } = this.real;
      return { ...executor, workspaces, secrets, files };
    }
    const answer = async <T>(work: () => T): Promise<T> => {
      await Promise.resolve();
      if (this.downNodes.has(nodeId)) throw new NodeUnavailableError();
      return work();
    };
    const workspaces: Partial<Executor['workspaces']> = {
      look: ({ id }) => answer(() => ({ exists: this.all.has(id), folder: null })),
      remove: ({ id }) =>
        answer(() => {
          if (this.refusesToRemove) throw new VcsError(`Refusing to remove ${id}`);
          this.all.delete(id);
        }),
      addedByBranch: ({ workspace }) => answer(() => this.#read(workspace, ({ head, texts }) => ({ head, texts: [...texts] }))),
      fetchBranch: ({ project, workspace, checked }) =>
        answer(() => {
          const { head } = this.#at(workspace);
          if (this.problem !== null) throw new VcsError(this.problem);
          if (checked !== null && checked !== head) throw new BranchMovedError('The branch moved');
          this.folders.push(project);
          const changed = !this.projectHeads.includes(head);
          if (changed) this.projectHeads.push(head);
          return { changed, head };
        }),
    };
    const secrets: Partial<Executor['secrets']> = {
      isReady: () => answer(() => this.isSearchReady),
      findInBranch: ({ workspace }) => answer(() => this.#read(workspace, ({ head, secrets: found }) => ({ head, secrets: [...found] }))),
    };
    const files: Partial<Executor['files']> = { deleteArtifacts: (id) => answer(() => void this.artifacts.delete(id)) };
    return { ...executor, workspaces, secrets, files } as unknown as Executor;
  }
}

export class FetchWorld {
  readonly world: SessionWorld;
  readonly clones = new PretendClones();
  readonly environment: Record<string, string>;
  readonly folder = temporaryFolder();
  readonly unrecovered = new Set<string>();
  readonly repository: SqliteRetentionRepository;
  readonly logs: LogArchive;
  branches!: BranchFetches;
  retention!: Retention;

  constructor(world: SessionWorld = aWorld('running')) {
    this.world = world;
    this.environment = {
      NIGHTDOKK_FORBIDDEN_PHRASES: path.join(this.folder, 'phrases.txt'),
      NIGHTDOKK_FORBIDDEN_MESSAGE: path.join(this.folder, 'message.txt'),
    };
    this.repository = new SqliteRetentionRepository(world.database, world.log);
    this.logs = new LogArchive(
      { logTurns: world.logTurns, spawn: vi.fn() },
      { folder: path.join(this.folder, 'logs'), maxStreamBytes: 100 },
      world.log,
    );
    this.clones.add(workspaceId(world.session));
    this.restart();
  }

  restart(): void {
    const { world, repository, logs, environment } = this;
    const { clock, log, stops, records } = world;
    const pretended = world.podman.executors();
    const executors: Executors = { of: (nodeId) => this.clones.executor(pretended.of(nodeId), nodeId) };
    const nodes = { isRecovered: (nodeId: string) => !this.unrecovered.has(nodeId) };
    const { sessions } = records;
    const shared = { sessions, executors, nodes, clock, log };
    const projectPlaceOf = ({ project_id, orchestrator }: Session) =>
      ({ id: project_id, folder: orchestrator === null ? 'owner' : 'copy' }) as const;
    this.branches = new BranchFetches({ ...shared, stops, projectPlaceOf, environment });
    const backups = new DailyBackups(repository, path.join(this.folder, 'backups'), clock.now);
    this.retention = new Retention({ ...shared, repository, backups, branches: this.branches, logs });
  }

  get session(): Session {
    return this.world.stored();
  }

  get clone(): Clone {
    return this.clones.all.get(workspaceId(this.world.session)) ?? this.clones.add(workspaceId(this.world.session));
  }

  forbid(...phrases: string[]): void {
    writeFileSync(this.environment.NIGHTDOKK_FORBIDDEN_PHRASES ?? '', phrases.join('\n'));
  }

  tick(): Promise<void> {
    return this.branches.fetchAll(ID);
  }
}
