import {
  BranchMovedError,
  ContainerNotStoppedError,
  ExpectedError,
  NodeUnavailableError,
  NotFoundError,
  SearchNotReadyError,
  SessionIsClosingError,
} from '../core/errors.ts';
import type { Executor, Executors, FoundSecret, WorkspaceBranch, WorkspacePort } from '../core/executor.ts';
import { findingsInText, type ForbiddenPhrases, render, distinctFindings } from '../core/forbidden.ts';
import { Locks } from '../core/lock.ts';
import type { Log } from '../core/log.ts';
import { create } from '../core/model.ts';
import type { ClockPort } from '../core/providers.ts';
import type { SessionRepositoryPort } from '../core/repositories.ts';
import { secretsReport } from '../core/secretsReport.ts';
import {
  type BranchFetch,
  BranchFetchDone,
  BranchFetchFailed,
  BranchFetchRefused,
  changeSession,
  type Session,
  workspaceId,
} from '../core/session.ts';
import { TERMINAL_STATES } from '../core/stateMachine.ts';
import type { ProjectPlaceOf } from './sessions.ts';
import type { SessionStops } from './sessionStops.ts';
import type { Still } from './stops.ts';

const SHOWN_FINDINGS = 20;

interface FetchParts {
  readonly sessions: SessionRepositoryPort;
  readonly executors: Executors;
  readonly stops: Pick<SessionStops, 'stopContainers'>;
  readonly projectPlaceOf: ProjectPlaceOf;
  readonly phrases: () => Promise<ForbiddenPhrases>;
  readonly message: () => Promise<string>;
  readonly clock: ClockPort;
  readonly log: Log;
}

class StopAgainError extends Error {
  override readonly name = 'StopAgainError';
}

interface Look {
  readonly head: string;
  readonly report: string | null;
}

interface Checked {
  readonly checked: string | null;
  readonly reports: readonly string[];
}

const reportOf = ({ head, secrets }: { head: string; secrets: readonly FoundSecret[] }): Look => ({
  head,
  report: secrets.length === 0 ? null : secretsReport(secrets, SHOWN_FINDINGS),
});

const isOver = ({ state, archived_at }: Session): boolean => TERMINAL_STATES.has(state) || archived_at !== null;

const stillEndedAs =
  ({ container_id }: Session): Still =>
  (session) =>
    isOver(session) && session.container_id === container_id;

const isFileError = (error: unknown): error is Error => error instanceof Error && 'syscall' in error;
const isFailure = (error: unknown): error is Error =>
  (error instanceof ExpectedError && !(error instanceof NotFoundError)) || isFileError(error);

export class BranchFetches {
  readonly #parts: FetchParts;
  readonly #turns = new Locks('other');
  readonly #waitForNode = new Set<string>();
  readonly #waitForSearch = new Set<string>();
  readonly #stopFailed = new Set<string>();

  constructor(parts: FetchParts) {
    this.#parts = parts;
  }

  async tick(nodeId: string): Promise<void> {
    for (const { id, node_id } of this.#parts.sessions.listUnfetchedSessions()) {
      if (node_id === nodeId) await this.fetchOnce(id);
    }
  }

  fetchOnce(sessionId: string): Promise<BranchFetch | null> {
    return this.#inTurn(sessionId, (session) => session.branch_fetch ?? this.#fetch(session));
  }

  fetchAgain(sessionId: string): Promise<BranchFetch | null> {
    return this.#inTurn(sessionId, (session) => this.#fetch(session));
  }

  #inTurn(sessionId: string, work: (session: Session) => BranchFetch | Promise<BranchFetch | null>): Promise<BranchFetch | null> {
    return this.#turns.hold(this.#stored(sessionId).node_id, () => {
      const session = this.#stored(sessionId);
      return isOver(session) ? work(session) : null;
    });
  }

  async #fetch(session: Session): Promise<BranchFetch | null> {
    const { id, node_id } = session;
    const result = await this.#resultOf(session);
    if (result === null) return null;
    this.#waitForNode.delete(node_id);
    this.#waitForSearch.delete(node_id);
    this.#stopFailed.delete(id);
    const { sessions } = this.#parts;
    return sessions.transaction(() => {
      const current = this.#stored(id);
      if (!stillEndedAs(session)(current)) return null;
      sessions.updateSession(changeSession(current, { branch_fetch: result }));
      return result;
    });
  }

  async #resultOf(session: Session): Promise<BranchFetch | null> {
    const { executors, clock, log } = this.#parts;
    try {
      return await this.#attempt(session);
    } catch (error) {
      if (error instanceof SessionIsClosingError) return null;
      if (error instanceof SearchNotReadyError) return this.#reportNoSearch(session);
      if (error instanceof NodeUnavailableError || error instanceof StopAgainError) return this.#reportWait(session, error);
      if (error instanceof BranchMovedError) {
        log.warning(`The branch fetch of session ${session.id} starts again: ${error.message}`);
        return null;
      }
      if (!isFailure(error)) throw error;
      if (!(await executors.of(session.node_id).node.isAvailable())) return this.#reportWait(session, error);
      log.warning(`Branch fetch failed for session ${session.id}: ${error.message}`);
      return create(BranchFetchFailed, { kind: 'failed', at: clock.now(), error: error.message });
    }
  }

  async #attempt(session: Session): Promise<BranchFetch | null> {
    const { executors, clock, projectPlaceOf } = this.#parts;
    const executor = executors.of(session.node_id);
    const { secrets, workspaces } = executor;
    const workspace = { kind: 'session', id: workspaceId(session) } as const;
    const { exists } = await workspaces.look(workspace);
    if (!exists) return create(BranchFetchDone, { kind: 'no_workspace', at: clock.now() });
    const isSearched = session.orchestrator !== null;
    if (isSearched && !(await secrets.isReady())) throw new SearchNotReadyError('The search for secrets is not installed');
    if (!(await this.#stopSoNoCommitFollows(session))) return null;
    const branch = { project: projectPlaceOf(session), workspace, branch: session.branch_name };
    const { checked, reports } = await this.#check(executor, branch, isSearched);
    if (reports.length > 0) return create(BranchFetchRefused, { kind: 'forbidden_mention', at: clock.now(), report: reports.join('\n\n') });
    const { changed, head } = await workspaces.fetchBranch({ ...branch, checked });
    return create(BranchFetchDone, { kind: changed ? 'fetched' : 'up_to_date', at: clock.now(), head });
  }

  async #stopSoNoCommitFollows(session: Session): Promise<boolean> {
    const { id, node_id } = session;
    await this.#requireAvailable(node_id);
    try {
      return await this.#parts.stops.stopContainers(id, stillEndedAs(session));
    } catch (error) {
      if (error instanceof SessionIsClosingError || !isFailure(error)) throw error;
      await this.#requireAvailable(node_id);
      if (this.#stopFailed.has(id)) throw new ContainerNotStoppedError(error);
      this.#stopFailed.add(id);
      throw new StopAgainError(error.message, { cause: error });
    }
  }

  async #check({ secrets, workspaces }: Executor, branch: WorkspaceBranch, isSearched: boolean): Promise<Checked> {
    const phrases = await this.#parts.phrases();
    const looks: Look[] = [];
    if (phrases.rules.length > 0) looks.push(await this.#lookForPhrases(phrases, await workspaces.addedByBranch(branch)));
    if (isSearched) looks.push(reportOf(await secrets.findInBranch({ ...branch, limit: SHOWN_FINDINGS })));
    const [checked = null, ...others] = new Set(looks.map(({ head }) => head));
    if (others.length > 0) throw new BranchMovedError('A commit was made between the two checks');
    return { checked, reports: looks.flatMap(({ report }) => report ?? []) };
  }

  async #lookForPhrases(phrases: ForbiddenPhrases, { head, texts }: Awaited<ReturnType<WorkspacePort['addedByBranch']>>): Promise<Look> {
    const found = texts.flatMap(({ where, text }) => findingsInText(phrases, where, text));
    if (found.length === 0) return { head, report: null };
    return { head, report: render(distinctFindings(found).slice(0, SHOWN_FINDINGS), await this.#parts.message()) };
  }

  async #requireAvailable(nodeId: string): Promise<void> {
    if (!(await this.#parts.executors.of(nodeId).node.isAvailable())) throw new NodeUnavailableError();
  }

  #reportWait({ id, node_id }: Session, error: Error): null {
    if (!this.#waitForNode.has(node_id)) this.#parts.log.warning(`A branch fetch waits for Podman, first for ${id}: ${error.message}`);
    this.#waitForNode.add(node_id);
    return null;
  }

  #reportNoSearch({ node_id }: Session): null {
    if (!this.#waitForSearch.has(node_id)) this.#parts.log.warning('The search for secrets is not installed, so runs wait for it');
    this.#waitForSearch.add(node_id);
    return null;
  }

  #stored(sessionId: string): Session {
    return this.#parts.sessions.getSession(sessionId);
  }
}
