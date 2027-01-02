import type { MoveFacts } from '../core/nextMove.ts';
import type { OrchestratorRepositoryPort, SnapshotRepositoryPort } from '../core/repositories.ts';
import type { OrchestratorRun, RunFacts } from '../core/run.ts';
import { WORK_STEP } from '../core/runProfile.ts';
import { lostRemark, returnsInARow } from '../core/runReturns.ts';
import type { BranchFetch, Session } from '../core/session.ts';
import { TERMINAL_STATES } from '../core/stateMachine.ts';
import { ProfileUnreadableError, readProfile } from './runProfiles.ts';
import type { LocalCheckRuns, RunPullRequestsPort } from './runs.ts';
import type { SessionsForRuns } from './sessions.ts';

export interface MoveFactParts {
  readonly runs: OrchestratorRepositoryPort;
  readonly snapshots: SnapshotRepositoryPort;
  readonly sessions: Pick<SessionsForRuns, 'mayStillRun' | 'fetchBranch'>;
  readonly pullRequests: Pick<RunPullRequestsPort, 'facts'>;
  readonly localChecks: LocalCheckRuns;
}

interface Look {
  readonly may_still_run: boolean;
  readonly fetch: BranchFetch | null;
  readonly is_settled: boolean;
}

const OPEN: Look = { may_still_run: false, fetch: null, is_settled: false };
const NO_COMMITS: RunFacts = {
  head: null,
  handed_over: new Set(),
  checks_passed: new Map(),
  unchecked: new Set(),
  reviewed: new Set(),
  issues: [],
};

export class MoveFactsReader {
  readonly #parts: MoveFactParts;

  constructor(parts: MoveFactParts) {
    this.#parts = parts;
  }

  async read(run: OrchestratorRun, last: Session | undefined, approved: boolean): Promise<MoveFacts> {
    const { runs, pullRequests } = this.#parts;
    const look = last === undefined ? OPEN : await this.#look(run.id, last);
    const head = look.is_settled ? runs.runFacts(run.id).head : null;
    const pull_request = await pullRequests.facts(run, head);
    const open: MoveFacts = {
      run_state: run.state,
      step_id: run.current_step_id || WORK_STEP,
      work: null,
      returns: 0,
      commits: NO_COMMITS,
      is_checked: false,
      needs_approval: false,
      approved,
      profile_error: null,
      pull_request,
    };
    return last === undefined ? open : this.#withWork(run, last, { open, look });
  }

  #withWork(run: OrchestratorRun, last: Session, { open, look }: { open: MoveFacts; look: Look }): MoveFacts {
    const { runs, localChecks } = this.#parts;
    const returns = runs.listReturns(run.id);
    const { may_still_run, fetch, is_settled } = look;
    const work = { state: last.state, may_still_run, fetch, has_conversation: false, lost_remark: null };
    if (!is_settled) return { ...open, work, returns: returns.length };
    return {
      ...open,
      work: { ...work, has_conversation: last.provider_session_id !== null, lost_remark: lostRemark(last, returns) },
      returns: returnsInARow(returns, runs.checksPassed(run.id)),
      commits: runs.runFacts(run.id),
      is_checked: localChecks.isChecked(run.id),
      ...this.#profileOf(run),
    };
  }

  async #look(runId: string, last: Session): Promise<Look> {
    const { runs, sessions } = this.#parts;
    if (!TERMINAL_STATES.has(last.state)) return OPEN;
    if (last.branch_fetch === null && (await sessions.mayStillRun(last))) return { ...OPEN, may_still_run: true };
    if (last.state === 'cancelled') return OPEN;
    const fetch = await sessions.fetchBranch(last.id);
    if (fetch !== null && 'head' in fetch && fetch.head !== null) {
      runs.recordHead(runId, fetch.head, { handedOver: last.state === 'completed' });
    }
    return { may_still_run: false, fetch, is_settled: true };
  }

  #profileOf(run: OrchestratorRun): Pick<MoveFacts, 'needs_approval' | 'profile_error'> {
    try {
      return { needs_approval: readProfile(this.#parts.snapshots, run).needs_approval, profile_error: null };
    } catch (error) {
      if (error instanceof ProfileUnreadableError) return { needs_approval: false, profile_error: error.error };
      throw error;
    }
  }
}
