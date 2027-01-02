import { NodeUnavailableError } from '../core/errors.ts';
import type { Executor, Executors } from '../core/executor.ts';
import type { Log } from '../core/log.ts';
import type { ClockPort } from '../core/providers.ts';
import type { RetentionRepositoryPort, SessionRepositoryPort } from '../core/repositories.ts';
import { type BranchFetch, type Session, workspaceId } from '../core/session.ts';
import { later, type Time } from '../core/time.ts';
import type { BranchFetches } from './branchFetches.ts';
import type { LogArchive } from './logArchive.ts';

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
  readonly clock: ClockPort;
  readonly log: Log;
}

interface Cutoffs {
  readonly workspace: Time;
  readonly files: Time;
}

const isSafe = (fetch: BranchFetch | null): boolean => fetch?.kind === 'fetched' || fetch?.kind === 'up_to_date';

export class Retention {
  readonly #parts: RetentionParts;
  #away = new Set<string>();

  constructor(parts: RetentionParts) {
    this.#parts = parts;
  }

  async run(): Promise<{ readonly isComplete: boolean }> {
    const { repository, backups, clock } = this.#parts;
    const now = clock.now();
    repository.pruneEventsBefore(later(now, -EVENTS_KEPT));
    await backups.compact();
    const cutoffs = { workspace: later(now, -WORKSPACE_KEPT), files: later(now, -FILES_KEPT) };
    const away = new Set<string>();
    let isComplete = true;
    for (const session of repository.expiredSessions(cutoffs.workspace)) {
      if (!(await this.#prune(session, cutoffs, away))) isComplete = false;
    }
    this.#report(away);
    await backups.backUpIfOn(now);
    return { isComplete };
  }

  #report(away: Set<string>): void {
    for (const nodeId of away) {
      if (!this.#away.has(nodeId)) this.#parts.log.warning(`Old files of sessions stay until node ${nodeId} answers`);
    }
    this.#away = away;
  }

  async #prune(session: Session, cutoffs: Cutoffs, away: Set<string>): Promise<boolean> {
    const { sessions, logs } = this.#parts;
    const onNode = (work: (executor: Executor) => Promise<boolean>): Promise<boolean> => this.#onNode(session.node_id, away, work);
    const isPruned = await onNode((executor) => this.#removeWorkspace(session, executor, cutoffs.workspace));
    const { archived_at, pinned } = sessions.getSession(session.id);
    if (archived_at === null || archived_at >= cutoffs.files || pinned) return isPruned;
    await logs.delete(session.id);
    const isDeleted = await onNode(async ({ files }) => {
      await files.deleteArtifacts(session.id);
      return true;
    });
    return isPruned && isDeleted;
  }

  async #onNode(nodeId: string, away: Set<string>, work: (executor: Executor) => Promise<boolean>): Promise<boolean> {
    try {
      return await work(this.#parts.executors.of(nodeId));
    } catch (error) {
      if (!(error instanceof NodeUnavailableError)) throw error;
      away.add(nodeId);
      return false;
    }
  }

  async #removeWorkspace(session: Session, { workspaces }: Executor, cutoff: Time): Promise<boolean> {
    const workspace = { kind: 'session', id: workspaceId(session) } as const;
    if (!(await workspaces.look(workspace)).exists) return true;
    if (!this.#parts.repository.isLastInExpiredWorkspace(session.id, cutoff)) return true;
    const fetch = await this.#fetchOf(session);
    if (isSafe(fetch)) await workspaces.remove(workspace);
    return fetch !== null;
  }

  async #fetchOf({ id, branch_fetch }: Session): Promise<BranchFetch | null> {
    return isSafe(branch_fetch) ? branch_fetch : this.#parts.branches.fetch(id);
  }
}
