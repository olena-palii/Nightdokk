import { PRETEND_COMMIT, pretendCodeIn } from '../pretendCode.ts';
import { Buffer } from 'node:buffer';
import { statSync } from 'node:fs';
import path from 'node:path';
import { ServerStartGate } from '../../app/startGate.ts';
import { SystemClock } from '../../app/systemClock.ts';
import { Artifact } from '../../core/artifact.ts';
import type { ContainerOrder, Executor } from '../../core/executor.ts';
import { newId } from '../../core/ids.ts';
import { create } from '../../core/model.ts';
import { Project, type WorktreeInfo } from '../../core/project.ts';
import type { ArtifactRepositoryPort } from '../../core/repositories.ts';
import { later } from '../../core/time.ts';
import { SqliteArtifactRepository } from '../../database/artifacts.ts';
import { SqliteProjectRepository } from '../../database/catalog.ts';
import { openDatabase } from '../../database/openDatabase.ts';
import { homeAddress } from '../../features/network-site/homeAddress.ts';
import { ConsoleLog } from '../../start/consoleLog.ts';
import { type StartedServer, startServer } from '../../start/server.ts';
import { StopRequest } from '../../start/stopRequest.ts';
import { pretendProvider } from '../pretendProvider.ts';
import { PretendExecutor } from '../stories/pretendExecutor.ts';
import { workingConnection } from '../stories/pretendParts.ts';

const SCREENSHOT = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jNn0AAAAASUVORK5CYII=', 'base64');
const PROJECTS = [
  { name: 'Nightdokk' },
  { name: 'Alpha', theme: { accent_color: '#20a890', background_style: 'tint' } },
  { name: 'Beta', theme: { accent_color: '#9d70ff', background_style: 'tint' } },
] as const;
const CODE = path.resolve(import.meta.dirname, '../../../..');
const STOP_MS = 10_000;

type Places = Readonly<Record<'folder' | 'home', string>>;

interface Said {
  readonly lines: readonly string[];
  readonly code: number;
}

class DemoExecutor {
  readonly #pretended: PretendExecutor;
  readonly #artifacts: ArtifactRepositoryPort;
  readonly #clock: SystemClock;
  readonly #worktree: string;
  readonly #ofWorktree = new Set<string>();
  readonly #executor: Executor;

  constructor({ folder, home }: Places, artifacts: ArtifactRepositoryPort, clock: SystemClock) {
    this.#pretended = new PretendExecutor(home, clock);
    this.#artifacts = artifacts;
    this.#clock = clock;
    this.#worktree = `${folder}/worktree`;
    const { containers, projects, workspaces, ...others } = this.#pretended.of();
    this.#executor = {
      ...others,
      containers: {
        ...containers,
        start: async (id) => {
          await containers.start(id);
          await this.#work(id);
        },
      },
      projects: {
        ...projects,
        lookAt: (place) => {
          const exists = place === home || place === this.#worktree || statSync(place, { throwIfNoEntry: false })?.isDirectory() === true;
          return Promise.resolve({ exists, readable: exists });
        },
        listWorktrees: async (project) => this.#withWorktree(await projects.listWorktrees(project)),
        worktreeStatuses: async (project) => this.#withWorktree(await projects.worktreeStatuses(project)),
      },
      workspaces: {
        ...workspaces,
        clone: async (order) => {
          await workspaces.clone(order);
          if (order.worktree === this.#worktree) this.#ofWorktree.add(order.workspace.id);
        },
      },
    };
  }

  of(): Executor {
    return this.#executor;
  }

  beforeRecovery(): Executor {
    return this.#executor;
  }

  #withWorktree<T extends WorktreeInfo>(found: readonly T[]): T[] {
    return found.flatMap((main) => [main, { ...main, path: this.#worktree, branch: 'feature/demo' }]);
  }

  async #work(container: string): Promise<void> {
    const { containers } = this.#pretended;
    const { lines, code } = await this.#answer(containers.running(container).order);
    containers.says(container, ['id', 'progress', ...lines]);
    containers.exits(container, code);
  }

  async #answer({ command, owner, workspace }: ContainerOrder): Promise<Said> {
    const prompt = command.at(-1);
    if (prompt === 'Wait for my reply') return { lines: ['wait'], code: 0 };
    if (prompt === 'Read the worktree' && !this.#ofWorktree.has(workspace.id)) return { lines: ['broken'], code: 1 };
    if (prompt === 'Capture a screenshot') await this.#capture(owner.id);
    return { lines: ['done'], code: 0 };
  }

  async #capture(session: string): Promise<void> {
    const name = 'capture.png';
    await this.#executor.files.writeAttachment({ session, name, content: SCREENSHOT });
    this.#artifacts.addArtifact(
      create(Artifact, {
        id: newId(),
        session_id: session,
        direction: 'agent_output',
        relative_path: name,
        mime_type: 'image/png',
        size_bytes: SCREENSHOT.length,
        created_at: this.#clock.now(),
      }),
    );
  }
}

export interface StartedDemo extends Pick<StartedServer, 'port'> {
  end(): Promise<boolean>;
}

export async function startDemo(folder: string, { port, startId = '' }: { port: number; startId?: string }): Promise<StartedDemo> {
  const home = `${folder}/project`;
  const clock = new SystemClock();
  const open = openDatabase(`${folder}/demo.db`);
  const projects = new SqliteProjectRepository(open.database);
  for (const [index, project] of PROJECTS.entries()) {
    projects.createProject(create(Project, { ...project, id: newId(), repo_path: home, created_at: later(clock.now(), index) }));
  }
  const executors = new DemoExecutor({ folder, home }, new SqliteArtifactRepository(open.database), clock);
  const starts = new ServerStartGate();
  const stop = new StopRequest(starts, STOP_MS);
  const parts = {
    open,
    backups: `${folder}/backups`,
    data: folder,
    home,
    code: CODE,
    commit: PRETEND_COMMIT,
    network: { homeAddress },
    flags: { audio_notifications: false },
    image: 'demo',
    startId,
    logsRequests: true,
    holdAwake: () => undefined,
    environment: { NIGHTDOKK_FORBIDDEN_PHRASES: `${folder}/phrases.txt` },
    clock,
    connection: workingConnection,
    providers: new Map([
      ['claude', pretendProvider],
      ['codex', pretendProvider],
    ]),
    keepExecutor: () => ({ executors, codeIn: pretendCodeIn, ready: Promise.resolve(), keep: () => Promise.resolve() }),
    log: new ConsoleLog(),
    starts,
  };
  const server = await startServer(parts, stop, { host: '127.0.0.1', port });
  return {
    port: server.port,
    end: () => {
      stop.askToStop();
      return server.end();
    },
  };
}
