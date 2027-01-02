import { setImmediate as nextTurn } from 'node:timers/promises';
import {
  BranchMovedError,
  ContainerNotStoppedError,
  ExpectedError,
  NodeUnavailableError,
  SearchNotReadyError,
  SessionIsClosingError,
} from '../core/errors.ts';
import type { ContainerInfo, AddedText, Executor, Executors, WorkspaceBranch } from '../core/executor.ts';
import { distinctFindings, type Finding, findingsInText, type ForbiddenPhrases, type listPath, render } from '../core/forbidden.ts';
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
import { readForbiddenMessage, readForbiddenPhrases } from './forbiddenList.ts';
import { withExpectedErrors } from './logFiles.ts';
import type { NodeStates } from './nodes.ts';
import type { ProjectPlaceOf } from './sessions.ts';
import type { SessionStops } from './sessionStops.ts';
import type { Still } from './stops.ts';

const SHOWN_FINDINGS = 20;
const LONGEST_PIECE_MS = 20;

class StopAgainError extends ExpectedError {
  override readonly name = 'StopAgainError';
}

export interface FetchParts {
  readonly sessions: Pick<SessionRepositoryPort, 'getSession' | 'listUnfetchedSessions' | 'transaction' | 'updateSession'>;
  readonly stops: Pick<SessionStops, 'stopContainers'>;
  readonly executors: Executors;
  readonly nodes: Pick<NodeStates, 'isRecovered'>;
  readonly projectPlaceOf: ProjectPlaceOf;
  readonly environment: Parameters<typeof listPath>[0];
  readonly clock: ClockPort;
  readonly log: Log;
}

class WorksAgainError extends ExpectedError {
  override readonly name = 'WorksAgainError';
}

interface Checked {
  readonly head: string | null;
  readonly report: string | null;
}

async function firstFindings(phrases: ForbiddenPhrases, texts: readonly AddedText[]): Promise<Finding[]> {
  let found: Finding[] = [];
  let since = performance.now();
  for (const { where, text } of texts) {
    const own = findingsInText(phrases, where, text, SHOWN_FINDINGS);
    if (own.length > 0) found = distinctFindings(found.concat(own)).slice(0, SHOWN_FINDINGS);
    if (found.length === SHOWN_FINDINGS) break;
    if (performance.now() - since > LONGEST_PIECE_MS) {
      await nextTurn();
      since = performance.now();
    }
  }
  return found;
}

async function secretsIn(order: WorkspaceBranch, { secrets }: Executor): Promise<Checked> {
  const { head, secrets: found } = await secrets.findInBranch({ ...order, limit: SHOWN_FINDINGS });
  return { head, report: found.length === 0 ? null : secretsReport(found, SHOWN_FINDINGS) };
}

const isOver = ({ state, archived_at }: Session): boolean => TERMINAL_STATES.has(state) || archived_at !== null;

const stillAs =
  ({ container_id }: Session): Still =>
  (session) =>
    session.container_id === container_id;

export class BranchFetches {
  readonly #parts: FetchParts;
  readonly #turns = new Locks('other');
  readonly #waitForNode = new Set<string>();
  readonly #waitForSearch = new Set<string>();
  readonly #stopFailed = new Set<string>();

  constructor(parts: FetchParts) {
    this.#parts = parts;
  }

  async fetchAll(nodeId: string): Promise<void> {
    const unfetched = this.#parts.sessions.listUnfetchedSessions().filter(({ node_id }) => node_id === nodeId);
    for (const { id } of unfetched) await this.fetchOnce(id);
  }

  fetchOnce(sessionId: string): Promise<BranchFetch | null> {
    return this.#inTurn(sessionId, (session) => (isOver(session) ? (session.branch_fetch ?? this.#record(session)) : null));
  }

  fetch(sessionId: string): Promise<BranchFetch | null> {
    return this.#inTurn(sessionId, (session) => this.#record(session));
  }

  #inTurn(sessionId: string, work: (session: Session) => BranchFetch | null | Promise<BranchFetch | null>): Promise<BranchFetch | null> {
    const { sessions } = this.#parts;
    return this.#turns.hold(sessions.getSession(sessionId).node_id, () => work(sessions.getSession(sessionId)));
  }

  async #record(session: Session): Promise<BranchFetch | null> {
    const { nodes, sessions } = this.#parts;
    if (!nodes.isRecovered(session.node_id)) return null;
    const branch_fetch = await this.#attempt(session).catch((error: unknown) => this.#failureOf(session, error));
    if (branch_fetch === null) return null;
    this.#waitForNode.delete(session.node_id);
    this.#waitForSearch.delete(session.node_id);
    this.#stopFailed.delete(session.id);
    return sessions.transaction(() => {
      const current = sessions.getSession(session.id);
      if (!stillAs(session)(current)) return null;
      sessions.updateSession(changeSession(current, { branch_fetch }));
      return branch_fetch;
    });
  }

  async #failureOf(session: Session, error: unknown): Promise<BranchFetch | null> {
    const { log, executors, clock } = this.#parts;
    if (!(error instanceof ExpectedError)) throw error;
    if (error instanceof SessionIsClosingError || error instanceof WorksAgainError) return null;
    if (error instanceof SearchNotReadyError) return this.#waitsForSearch(session);
    if (error instanceof BranchMovedError) {
      log.warning(`The branch fetch of session ${session.id} starts again: ${error.message}`);
      return null;
    }
    const waits = error instanceof NodeUnavailableError || error instanceof StopAgainError;
    if (waits || !(await executors.of(session.node_id).node.isAvailable())) return this.#waitsForNode(session, error);
    log.warning(`Branch fetch failed for session ${session.id}: ${error.message}`);
    return create(BranchFetchFailed, { kind: 'failed', at: clock.now(), error: error.message });
  }

  #waitsForSearch({ node_id }: Session): null {
    if (!this.#waitForSearch.has(node_id)) this.#parts.log.warning('The search for secrets is not installed, so runs wait for it');
    this.#waitForSearch.add(node_id);
    return null;
  }

  #waitsForNode({ id, node_id }: Session, error: Error): null {
    if (!this.#waitForNode.has(node_id)) this.#parts.log.warning(`A branch fetch waits for Podman, first for ${id}: ${error.message}`);
    this.#waitForNode.add(node_id);
    return null;
  }

  async #attempt(session: Session): Promise<BranchFetch> {
    const { executors, clock, projectPlaceOf } = this.#parts;
    const executor = executors.of(session.node_id);
    const workspace = { kind: 'session', id: workspaceId(session) } as const;
    if (!(await executor.workspaces.look(workspace)).exists) return create(BranchFetchDone, { kind: 'no_workspace', at: clock.now() });
    const isOfRun = session.orchestrator !== null;
    if (isOfRun && !(await executor.secrets.isReady())) throw new SearchNotReadyError('The search for secrets is not installed');
    await this.#stopSoNoCommitFollows(session, executor);
    const order = { project: projectPlaceOf(session), workspace, branch: session.branch_name };
    const { head: checked, report } = await this.#check(order, executor, isOfRun);
    if (report !== null) return create(BranchFetchRefused, { kind: 'forbidden_mention', at: clock.now(), report });
    const { changed, head } = await executor.workspaces.fetchBranch({ ...order, checked });
    return create(BranchFetchDone, { kind: changed ? 'fetched' : 'up_to_date', at: clock.now(), head });
  }

  async #stopSoNoCommitFollows(session: Session, { node, containers }: Executor): Promise<void> {
    const { id, container_id } = session;
    const requireNode = async (): Promise<void> => {
      if (!(await node.isAvailable())) throw new NodeUnavailableError();
    };
    await requireNode();
    try {
      if (!(await this.#parts.stops.stopContainers(id, stillAs(session)))) throw new WorksAgainError('The session works again');
    } catch (error) {
      if (!(error instanceof ExpectedError) || error instanceof SessionIsClosingError || error instanceof WorksAgainError) throw error;
      await requireNode();
      const isLeftover = (found: ContainerInfo): boolean =>
        found.session === id && found.id !== container_id && (found.running || !found.started);
      const waitsForCleanup = (await containers.list()).some(isLeftover);
      if (this.#stopFailed.has(id) && !waitsForCleanup) throw new ContainerNotStoppedError(error);
      this.#stopFailed.add(id);
      throw new StopAgainError(error.message, { cause: error });
    }
  }

  async #check(order: WorkspaceBranch, executor: Executor, isOfRun: boolean): Promise<Checked> {
    const mentions = await this.#mentions(order, executor);
    const secrets = isOfRun ? await secretsIn(order, executor) : null;
    const checks = [mentions, secrets].filter((each) => each !== null);
    const [first] = checks;
    if (checks.some(({ head }) => head !== first?.head)) throw new BranchMovedError(`${order.branch} got a commit between two checks`);
    const reports = checks.map(({ report }) => report).filter((each) => each !== null);
    return { head: first?.head ?? null, report: reports.length === 0 ? null : reports.join('\n\n') };
  }

  async #mentions(order: WorkspaceBranch, { workspaces }: Executor): Promise<Checked | null> {
    const { environment } = this.#parts;
    const phrases = await withExpectedErrors(() => readForbiddenPhrases(environment));
    if (phrases.rules.length === 0) return null;
    const { head, texts } = await workspaces.addedByBranch(order);
    const found = await firstFindings(phrases, texts);
    if (found.length === 0) return { head, report: null };
    const message = await withExpectedErrors(() => readForbiddenMessage(environment));
    return { head, report: render(found, message) };
  }
}
