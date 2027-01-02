import { NodeUnavailableError } from '../core/errors.ts';
import type { Executor, Executors } from '../core/executor.ts';
import type { Log } from '../core/log.ts';
import type { ClockPort } from '../core/providers.ts';
import type { RetentionRepositoryPort, SessionRepositoryPort } from '../core/repositories.ts';
import { type Session, workspaceId } from '../core/session.ts';
import { later, type Time } from '../core/time.ts';
import type { BranchFetches } from './branchFetches.ts';
import type { LogArchive } from './logArchive.ts';
import type { NodeStates } from './nodes.ts';

const DAY = 24 * 60 * 60 * 1000;
const EVENTS_KEPT = 90 * DAY;
const WORKSPACE_KEPT = 7 * DAY;
const FILES_KEPT = 30 * DAY;

export interface RetentionParts {
  readonly repository: Pick<RetentionRepositoryPort, 'pruneEventsBefore' | 'expiredSessions' | 'isLastInExpiredWorkspace'>;
  readonly backups: { compact(): Promise<void>; backUpIfOn(now: Time): Promise<void> };
  readonly sessions: Pick<SessionRepositoryPort, 'getSession'>;
  readonly branches: Pick<BranchFetches, 'fetch'>;
  readonly logs: Pick<LogArchive, 'delete'>;
  readonly executors: Executors;
  readonly nodes: Pick<NodeStates, 'isRecovered'>;
  readonly clock: ClockPort;
  readonly log: Log;
}

interface Cutoffs {
  readonly workspace: Time;
  readonly files: Time;
}

export class Retention {
  readonly #parts: RetentionParts;
  #waiting: ReadonlySet<string> = new Set();

  constructor(parts: RetentionParts) {
    this.#parts = parts;
  }

  async run(): Promise<{ readonly isComplete: boolean }> {
    const { repository, backups, clock } = this.#parts;
    const now = clock.now();
    repository.pruneEventsBefore(later(now, -EVENTS_KEPT));
    await backups.compact();
    const cutoffs = { workspace: later(now, -WORKSPACE_KEPT), files: later(now, -FILES_KEPT) };
    const waiting = new Set<string>();
    for (const session of repository.expiredSessions(cutoffs.workspace)) {
      if (!(await this.#prune(session, cutoffs))) waiting.add(session.node_id);
    }
    this.#report(waiting);
    await backups.backUpIfOn(now);
    return { isComplete: waiting.size === 0 };
  }

  #report(waiting: ReadonlySet<string>): void {
    for (const nodeId of waiting) {
      if (!this.#waiting.has(nodeId)) this.#parts.log.warning(`Old files of sessions stay until node ${nodeId} answers`);
    }
    this.#waiting = waiting;
  }

  async #prune(session: Session, cutoffs: Cutoffs): Promise<boolean> {
    const { sessions, logs } = this.#parts;
    const isPruned = await this.#onNode(session, (executor) => this.#removeWorkspace(session, executor, cutoffs.workspace));
    const { archived_at, pinned } = sessions.getSession(session.id);
    if (archived_at === null || archived_at >= cutoffs.files || pinned) return isPruned;
    await logs.delete(session.id);
    return (await this.#onNode(session, ({ files }) => files.deleteArtifacts(session.id))) && isPruned;
  }

  async #onNode({ node_id }: Session, work: (executor: Executor) => Promise<void>): Promise<boolean> {
    const { nodes, executors } = this.#parts;
    if (!nodes.isRecovered(node_id)) return false;
    try {
      await work(executors.of(node_id));
      return true;
    } catch (error) {
      if (error instanceof NodeUnavailableError) return false;
      throw error;
    }
  }

  async #removeWorkspace(session: Session, { workspaces }: Executor, cutoff: Time): Promise<void> {
    const workspace = { kind: 'session', id: workspaceId(session) } as const;
    if (!(await workspaces.look(workspace)).exists) return;
    if (!this.#parts.repository.isLastInExpiredWorkspace(session.id, cutoff)) return;
    if (await this.#commitsAreSafe(session)) await workspaces.remove(workspace);
  }

  async #commitsAreSafe({ id, branch_fetch }: Session): Promise<boolean> {
    const isSafe = (kind: string | undefined): boolean => kind === 'fetched' || kind === 'up_to_date';
    return isSafe(branch_fetch?.kind) || isSafe((await this.#parts.branches.fetch(id))?.kind);
  }
}
