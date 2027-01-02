import { InvalidValueError, NodeUnavailableError, NotFoundError } from '../core/errors.ts';
import type { ContainerInfo, ExecutorsForRecovery } from '../core/executor.ts';
import type { SessionRepositoryPort } from '../core/repositories.ts';
import { changeSession, isClosing, isFinishing, type Session } from '../core/session.ts';
import type { ContainerCleanup } from './containerCleanup.ts';
import type { LogArchive } from './logArchive.ts';
import type { OutputReader } from './outputReader.ts';
import type { SessionStates } from './sessionStates.ts';
import type { SessionStops } from './sessionStops.ts';

interface RecoveryParts {
  readonly sessions: SessionRepositoryPort;
  readonly executors: ExecutorsForRecovery;
  readonly states: Pick<SessionStates, 'move'>;
  readonly stops: Pick<SessionStops, 'saveAlone'>;
  readonly output: Pick<OutputReader, 'noteEnded'>;
  readonly cleanup: Pick<ContainerCleanup, 'stopUnneeded' | 'hasStopped'>;
  readonly logs: Pick<LogArchive, 'foldersWithLog' | 'compressLeftOver'>;
}

export class SessionRecovery {
  readonly #parts: RecoveryParts;

  constructor(parts: RecoveryParts) {
    this.#parts = parts;
  }

  async recover(nodeId: string): Promise<void> {
    const { executors, cleanup, logs } = this.#parts;
    await this.#requireAvailable(nodeId);
    const archived = await this.#archivedWithLog(nodeId);
    const active = this.#activeOn(nodeId);
    const listed = await executors.beforeRecovery(nodeId).containers.list();
    for (const container of listed) {
      const session = active.get(container.session);
      if (!container.started || session === undefined) continue;
      if (session.container_id !== null && session.container_id !== container.id) continue;
      active.delete(session.id);
      await this.#reattach(session, container);
    }
    for (const missing of active.values()) await this.#failMissing(missing);
    await cleanup.stopUnneeded(nodeId);
    await this.#requireAvailable(nodeId);
    const stopped = archived.filter((id) => cleanup.hasStopped(nodeId, id));
    if (stopped.length > 0) logs.compressLeftOver(stopped);
  }

  async #requireAvailable(nodeId: string): Promise<void> {
    if (!(await this.#parts.executors.beforeRecovery(nodeId).node.isAvailable())) throw new NodeUnavailableError();
  }

  async #reattach(read: Session, { id, running }: ContainerInfo): Promise<void> {
    const { sessions, states, stops, output } = this.#parts;
    await stops.saveAlone(read.id, (session) => {
      if (isClosing(session) || session.state !== read.state) return session;
      const isNew = session.container_id !== id;
      const followed = isNew ? changeSession(session, { container_id: id, stream_line_offset: 0 }) : session;
      if (followed.state === 'provisioning') return states.move(followed, 'running');
      if (isNew) sessions.updateSession(followed);
      return followed;
    });
    if (!running) output.noteEnded(id);
  }

  async #failMissing(read: Session): Promise<void> {
    await this.#parts.stops.saveAlone(read.id, (session) => {
      if (isFinishing(session) || session.state !== read.state) return session;
      return this.#parts.states.move(session, 'failed', { error: 'Managed container is missing' });
    });
  }

  #activeOn(nodeId: string): Map<string, Session> {
    const { sessions } = this.#parts;
    const active = (['provisioning', 'running'] as const).flatMap((state) => sessions.listSessions({ state }));
    return new Map(active.filter(({ node_id }) => node_id === nodeId).map((session) => [session.id, session]));
  }

  async #archivedWithLog(nodeId: string): Promise<string[]> {
    const folders = await this.#parts.logs.foldersWithLog();
    return folders.filter((folder) => this.#isArchivedOn(nodeId, folder));
  }

  #isArchivedOn(nodeId: string, folder: string): boolean {
    try {
      const { node_id, archived_at } = this.#parts.sessions.getSession(folder);
      return node_id === nodeId && archived_at !== null;
    } catch (error) {
      if (error instanceof NotFoundError || error instanceof InvalidValueError) return false;
      throw error;
    }
  }
}
