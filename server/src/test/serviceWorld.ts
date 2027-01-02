import { vi } from 'vitest';
import { ReplyUploads } from '../app/replyUploads.ts';
import { SessionRequests } from '../app/sessionRequests.ts';
import { SessionService, type StartSignIns } from '../app/sessionService.ts';
import type { ReplyFile, SignInQuestions } from '../app/sessions.ts';
import type { ServerStartGate } from '../app/startGate.ts';
import { WaitingActions } from '../app/waitingActions.ts';
import { inNewContext } from '../core/lock.ts';
import { BranchMovedError, DiskFullError, NodeUnavailableError, NoSuchArtifactError } from '../core/errors.ts';
import type { AddedText, Executor, Executors, FoundSecret, Place, WorkspacePort } from '../core/executor.ts';
import { create } from '../core/model.ts';
import { WorktreeInfo } from '../core/project.ts';
import type { ConnectionsPort, ProviderPort } from '../core/providers.ts';
import type { Session } from '../core/session.ts';
import { SqliteArtifactRepository } from '../database/artifacts.ts';
import { SqliteProjectRepository, SqliteSnapshotRepository } from '../database/catalog.ts';
import { SqliteOrchestratorRepository } from '../database/orchestrators.ts';
import { type ReadingOptions, ReadingWorld } from './readingWorld.ts';
import { ID } from './samples.ts';
import { aWorld, SessionWorld, type Situation } from './sessionWorld.ts';
import { aRun } from './storedRuns.ts';
import { anotherSession, storedSession } from './storedSession.ts';

const PIECE = 4;
const worktree = (path: string, branch: string | null): WorktreeInfo => create(WorktreeInfo, { path, branch, head_sha: 'a'.repeat(40) });

export class PretendComputer {
  worktrees = [worktree('/projects/demo', 'main'), worktree('/projects/feature', 'feature')];
  readonly unreadable = new Set<string>();
  readonly workspaces = new Map<string, string>();
  readonly files = new Map<string, Uint8Array>();
  readonly folders: string[] = [];
  readonly clones: object[] = [];
  readonly copied: [string, string][] = [];
  hasChanges: () => boolean = () => false;
  problem: string | null = null;
  isFull = false;
  remoteUrl: string | null = null;
  manifests: string[] = [];
  head = 'a'.repeat(40);
  texts: AddedText[] = [];
  secrets: FoundSecret[] = [];
  isSearchReady = true;
  searches = 0;
  onLook: () => Promise<unknown> = () => Promise.resolve();
  readonly fetches: Parameters<WorkspacePort['fetchBranch']>[0][] = [];
  version: (offset: number) => string = () => 'first';
}

type WorldLimits = Pick<ReadingOptions, 'maxBytes' | 'maxEvents' | 'folder'>;

export class ServiceWorld {
  readonly world: SessionWorld;
  readonly reading: ReadingWorld;
  readonly computer = new PretendComputer();
  readonly jobs: (() => Promise<void>)[] = [];
  readonly signIns = {
    readMark: vi.fn<StartSignIns['readMark']>(() => Promise.resolve()),
    noteStart: vi.fn<StartSignIns['noteStart']>(),
    mayStart: vi.fn<SignInQuestions['mayStart']>(() => true),
    queueHold: vi.fn<SignInQuestions['queueHold']>(() => null),
  };
  readonly connections = {
    checkNow: vi.fn<ConnectionsPort['checkNow']>(() => Promise.resolve(true)),
    holds: vi.fn<ConnectionsPort['holds']>(() => true),
  };
  readonly serverDisk = { checkFreeSpace: vi.fn(() => Promise.resolve()) };
  readonly records;
  isRecovered = true;
  service!: SessionService;
  requests!: SessionRequests;
  waitingActions!: WaitingActions;
  starts!: ServerStartGate;
  executors!: Executors;

  constructor(world: SessionWorld, limits: WorldLimits = {}) {
    this.world = world;
    this.reading = new ReadingWorld({ world, ...limits });
    this.records = { ...world.records, artifacts: new SqliteArtifactRepository(world.database) };
    this.#build();
  }

  restart(): void {
    this.reading.restart();
    this.jobs.length = 0;
    this.#build();
  }

  #build(): void {
    const { world, records, signIns, connections, serverDisk, reading } = this;
    const { clock, log, states, stops, launches } = world;
    const executors = this.#executors();
    this.executors = executors;
    this.starts = world.starts;
    const spawn = (work: () => Promise<void>): void => void this.jobs.push(work);
    this.waitingActions = new WaitingActions({ stops, starts: this.starts, spawn, log });
    this.service = new SessionService({
      records,
      executors,
      serverDisk,
      projectPlaceOf: ({ project_id }) => ({ id: project_id, folder: 'owner' }),
      providers: { get: (name: string) => (name === 'unknown' ? undefined : reading.provider) } as unknown as ReadonlyMap<
        string,
        ProviderPort
      >,
      image: 'agent',
      clock,
      connections,
      signIns,
      starts: this.starts,
      states,
      stops,
      launches,
      readers: reading.readers,
      uploads: new ReplyUploads({ executors, clock, log }),
      waitingActions: this.waitingActions,
    });
    this.requests = new SessionRequests({
      service: this.service,
      sessions: records.sessions,
      artifacts: records.artifacts,
      projects: new SqliteProjectRepository(world.database),
      snapshots: new SqliteSnapshotRepository(world.database),
      executors,
      nodes: {
        requireAvailable: () => (world.podman.isAvailable ? Promise.resolve() : Promise.reject(new NodeUnavailableError())),
        isRecovered: () => this.isRecovered,
      },
      nodeId: ID,
      clock,
      log,
    });
  }

  get session(): Session {
    return this.world.stored();
  }

  get question(): number {
    return this.session.question_id ?? 0;
  }

  get commands(): (readonly string[])[] {
    return this.world.podman.orders.map(({ command }) => command);
  }

  start(prompt = 'hello'): Promise<Session> {
    return this.service.start(this.world.session, prompt, { source: { kind: 'source_ref' } });
  }

  async startAndRead(...lines: string[]): Promise<Session> {
    await this.start();
    return this.reading.read('id', ...lines);
  }

  reply(text = 'go on', files: readonly ReplyFile[] = [], question = this.question): Promise<Session> {
    return this.service.reply(this.session.id, question, text, files);
  }

  async runJobs(): Promise<Session> {
    for (const job of this.jobs.splice(0)) await inNewContext(job);
    return this.session;
  }

  #executors(): Executors {
    const { computer } = this;
    const { podman } = this.world;
    const keyOf = (session: string, name: string): string => `${session}/${name}`;
    const workspaces: Partial<Executor['workspaces']> = {
      clone: (order) =>
        podman.call('clone', () => {
          computer.clones.push(order);
          computer.workspaces.set(order.workspace.id, `/workspaces/${order.workspace.id}`);
        }),
      look: ({ id }: Place) => {
        const folder = computer.workspaces.get(id) ?? null;
        return computer.onLook().then(() => ({ exists: folder !== null, folder }));
      },
      addedByBranch: () => podman.call('look at the branch', () => ({ head: computer.head, texts: computer.texts })),
      fetchBranch: (order) =>
        podman.call('fetch', () => {
          if (order.checked !== null && order.checked !== computer.head) throw new BranchMovedError('the branch moved');
          computer.fetches.push(order);
          return { changed: true, head: computer.head };
        }),
      hasUncommittedChanges: () => Promise.resolve().then(() => computer.hasChanges()),
    };
    const files: Partial<Executor['files']> = {
      createFolders: (id) => podman.call('create folders', () => void computer.folders.push(id)),
      copyArtifacts: (from, to) => podman.call('copy artifacts', () => void computer.copied.push([from, to])),
      writeAttachment: ({ session, name, content }) =>
        podman.call('write a file', () => void computer.files.set(keyOf(session, name), content)),
      removeAttachment: (session, name) => podman.call('remove a file', () => void computer.files.delete(keyOf(session, name))),
      readArtifact: ({ session, path, offset }) => {
        const content = computer.files.get(keyOf(session, path));
        if (content === undefined) return Promise.reject(new NoSuchArtifactError('no such file'));
        const piece = content.subarray(offset, offset + PIECE);
        return Promise.resolve({
          content: piece,
          version: computer.version(offset),
          is_last: offset + piece.length >= content.length,
        });
      },
    };
    const secrets: Partial<Executor['secrets']> = {
      isReady: () => Promise.resolve(computer.isSearchReady),
      findInBranch: () =>
        podman.call('search', () => {
          computer.searches += 1;
          return { head: computer.head, secrets: computer.secrets };
        }),
    };
    const projects: Partial<Executor['projects']> = {
      listWorktrees: () => Promise.resolve(computer.worktrees),
      lookAt: (path) => Promise.resolve({ exists: true, readable: !computer.unreadable.has(path) }),
      remoteUrl: () => Promise.resolve(computer.remoteUrl),
      manifestNames: () => Promise.resolve(computer.manifests),
    };
    const { containers, node } = podman.executors().of(ID);
    const ownNode: Partial<Executor['node']> = {
      isAvailable: () => node.isAvailable(),
      workspaceProblem: () => Promise.resolve(computer.problem),
      checkFreeSpace: () => (computer.isFull ? Promise.reject(new DiskFullError('disk full')) : Promise.resolve(1)),
    };
    return { of: () => ({ containers, node: ownNode, projects, workspaces, files, secrets }) as unknown as Executor };
  }
}

export function aNewSession(limits: WorldLimits = {}, fields: Partial<Session> = {}): ServiceWorld {
  const { database } = storedSession();
  const run = fields.orchestrator?.run_id;
  if (run !== undefined) new SqliteOrchestratorRepository(database).createRun(aRun(Number(run.slice(-12))));
  return new ServiceWorld(new SessionWorld(database, anotherSession(2, { state: 'queued', ...fields })), limits);
}

export function aResumable(situation: Situation, own = aWorld(situation), folder?: string): ServiceWorld {
  const world = new ServiceWorld(own, folder === undefined ? {} : { folder });
  world.records.sessions.updateSession({ ...world.session, provider_session_id: 'provider-id' });
  return world;
}

export const aFile = (name: string, text = 'yes'): ReplyFile => ({
  name,
  mime_type: 'text/plain',
  content: new TextEncoder().encode(text),
});
