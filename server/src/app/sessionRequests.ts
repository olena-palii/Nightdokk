import type { Artifact } from '../core/artifact.ts';
import { ExecutorFailedError, NodeMismatchError, NodeTimeoutError, NodeUnavailableError, NotFoundError, VcsError } from '../core/errors.ts';
import type { Executor, Executors, Place } from '../core/executor.ts';
import { newId } from '../core/ids.ts';
import type { Log } from '../core/log.ts';
import { create } from '../core/model.ts';
import { ConfigSnapshot, sha256Of } from '../core/project.ts';
import type { ClockPort } from '../core/providers.ts';
import type { ArtifactRepositoryPort, ProjectRepositoryPort, SessionRepositoryPort, SnapshotRepositoryPort } from '../core/repositories.ts';
import { Session, workspaceId } from '../core/session.ts';
import { WORKING_STATES } from '../core/stateMachine.ts';
import type { NodeStates } from './nodes.ts';
import type { SessionService } from './sessionService.ts';
import type { NewSession, ReplyFile, SessionActions } from './sessions.ts';

const PIECE_BYTES = 1024 * 1024;
const UNREADABLE = [VcsError, ExecutorFailedError, NodeTimeoutError];

interface RequestParts {
  readonly service: Pick<SessionService, 'start' | 'reply' | 'cancel' | 'archive' | 'acknowledgeStop'>;
  readonly sessions: SessionRepositoryPort;
  readonly artifacts: ArtifactRepositoryPort;
  readonly projects: ProjectRepositoryPort;
  readonly snapshots: SnapshotRepositoryPort;
  readonly executors: Executors;
  readonly nodes: Pick<NodeStates, 'requireAvailable' | 'isRecovered'>;
  readonly nodeId: string;
  readonly clock: ClockPort;
  readonly log: Log;
}

const workspaceOf = (session: Session): Place => ({ kind: 'session', id: workspaceId(session) });

async function* pieces({ files }: Pick<Executor, 'files'>, { session_id, relative_path }: Artifact): AsyncGenerator<Uint8Array> {
  let [offset, isLast] = [0, false];
  let version: string | null = null;
  while (!isLast) {
    const piece = await files.readArtifact({ session: session_id, path: relative_path, offset, size: PIECE_BYTES });
    version ??= piece.version;
    if (piece.version !== version) throw new ExecutorFailedError('The artifact changed while it was read');
    yield piece.content;
    offset += piece.content.byteLength;
    isLast = piece.is_last;
  }
}

export class SessionRequests implements SessionActions {
  readonly #parts: RequestParts;

  constructor(parts: RequestParts) {
    this.#parts = parts;
  }

  async create(wanted: NewSession): Promise<Session> {
    const { service, nodes, nodeId, projects, snapshots, clock } = this.#parts;
    await nodes.requireAvailable(nodeId);
    if (wanted.node_id !== null && wanted.node_id !== nodeId) throw new NodeMismatchError();
    const project = projects.getProject(wanted.project_id);
    const payload_json = JSON.stringify(wanted);
    const now = clock.now();
    const snapshot = snapshots.saveOrGetSnapshot(
      create(ConfigSnapshot, { id: newId(), kind: 'session', sha256: sha256Of(payload_json), payload_json, created_at: now }),
    );
    const id = newId();
    const session = create(Session, {
      id,
      node_id: nodeId,
      project_id: project.id,
      snapshot_id: snapshot.id,
      title: wanted.title,
      provider: wanted.provider,
      agent: wanted.agent,
      mode: wanted.mode,
      source_ref: wanted.source_ref ?? project.default_branch,
      needs_graphics: wanted.needs_graphics,
      branch_name: `nightdokk/${id}`,
      state: 'queued',
      created_at: now,
      updated_at: now,
    });
    return service.start(session, wanted.prompt, { source: { kind: 'source_ref' }, tags: wanted.tags });
  }

  async reply(sessionId: string, question: number, text: string, files: readonly ReplyFile[]): Promise<Session> {
    await this.#parts.nodes.requireAvailable(this.#stored(sessionId).node_id);
    return this.#parts.service.reply(sessionId, question, text, files);
  }

  cancel(sessionId: string): Session {
    return this.#parts.service.cancel(sessionId);
  }

  archive(sessionId: string): Session {
    return this.#parts.service.archive(sessionId);
  }

  acknowledgeStop(sessionId: string, number: number): Session {
    if (!this.#parts.nodes.isRecovered(this.#stored(sessionId).node_id)) throw new NodeUnavailableError();
    return this.#parts.service.acknowledgeStop(sessionId, number);
  }

  async previewArchive(sessionId: string): Promise<{ stops_agent: boolean; uncommitted_changes: boolean | null }> {
    const session = this.#stored(sessionId);
    const uncommitted_changes = await this.#hasUncommittedChanges(session);
    return { stops_agent: WORKING_STATES.has(session.state), uncommitted_changes };
  }

  async files(sessionId: string): Promise<{ path: string | null }> {
    const session = this.#stored(sessionId);
    const { folder } = await this.#executorOf(session).workspaces.look(workspaceOf(session));
    return { path: folder };
  }

  openArtifact(sessionId: string, artifactId: string): Promise<{ artifact: Artifact; content: AsyncIterable<Uint8Array> }> {
    return Promise.resolve().then(() => {
      const session = this.#stored(sessionId);
      const artifact = this.#parts.artifacts.listArtifacts(sessionId).find(({ id }) => id === artifactId);
      if (artifact === undefined) throw new NotFoundError('Artifact not found');
      return { artifact, content: pieces(this.#executorOf(session), artifact) };
    });
  }

  async #hasUncommittedChanges(session: Session): Promise<boolean | null> {
    const { workspaces } = this.#executorOf(session);
    const workspace = workspaceOf(session);
    try {
      const { exists } = await workspaces.look(workspace);
      if (!exists) return false;
      return await workspaces.hasUncommittedChanges(workspace);
    } catch (error) {
      if (!UNREADABLE.some((kind) => error instanceof kind)) throw error;
      this.#parts.log.error(`The changes of session ${session.id} cannot be read`, error);
      return null;
    }
  }

  #executorOf({ node_id }: Session): Executor {
    return this.#parts.executors.of(node_id);
  }

  #stored(sessionId: string): Session {
    return this.#parts.sessions.getSession(sessionId);
  }
}
