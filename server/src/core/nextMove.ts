import { create } from './model.ts';
import type { PullRequestFacts } from './pullRequests.ts';
import { type OrchestratorRunState, type RunFacts, WorkflowFailure } from './run.ts';
import { MAX_RETURNS, type MentionRefused, type ReturnReason, sourceOf } from './runReturns.ts';
import { workOutcome } from './runStages.ts';
import type { BranchFetch } from './session.ts';
import { type SessionState, TERMINAL_STATES } from './stateMachine.ts';

export interface WorkFacts {
  readonly state: SessionState;
  readonly may_still_run: boolean;
  readonly has_conversation: boolean;
  readonly lost_remark: ReturnReason | null;
  readonly fetch: BranchFetch | null;
}

export interface MoveFacts {
  readonly run_state: OrchestratorRunState;
  readonly step_id: string;
  readonly work: WorkFacts | null;
  readonly returns: number;
  readonly commits: RunFacts;
  readonly is_checked: boolean;
  readonly needs_approval: boolean;
  readonly approved: boolean;
  readonly profile_error: string | null;
  readonly pull_request: PullRequestFacts | null;
}

export interface StartNewAgent {
  readonly kind: 'start_new_agent';
  readonly reason: ReturnReason;
  readonly is_return: boolean;
  readonly refused_since: MentionRefused | null;
  readonly is_settled: boolean;
}

export type SettledMove =
  | { readonly kind: 'wait' }
  | { readonly kind: 'follow'; readonly state: 'running' | 'paused_limit' }
  | { readonly kind: 'publish'; readonly commit: string }
  | { readonly kind: 'ask_for_approval' }
  | { readonly kind: 'complete' }
  | { readonly kind: 'cancel' }
  | { readonly kind: 'fail'; readonly reason: WorkflowFailure };

export type Move =
  SettledMove | { readonly kind: 'start_work' } | { readonly kind: 'continue_work'; readonly reason: ReturnReason } | StartNewAgent;

const WAIT: Move = { kind: 'wait' };
const COMPLETE: Move = { kind: 'complete' };
const CANCEL: Move = { kind: 'cancel' };

const fail = (reason: WorkflowFailure): Move => ({ kind: 'fail', reason: create(WorkflowFailure, reason) });

const startNewAgent = (agent: Pick<StartNewAgent, 'reason' | 'is_return'> & Partial<StartNewAgent>): Move => ({
  refused_since: null,
  is_settled: false,
  ...agent,
  kind: 'start_new_agent',
});

export function nextMove(facts: MoveFacts): Move {
  const { work, pull_request } = facts;
  if (pull_request?.state === 'merged') return COMPLETE;
  if (pull_request?.state === 'closed') return CANCEL;
  if (work === null) return { kind: 'start_work' };
  if (!TERMINAL_STATES.has(work.state)) return follow(facts.run_state, work.state);
  if (work.may_still_run) return WAIT;
  return work.state === 'cancelled' ? CANCEL : afterWork(facts, work);
}

function follow(run: OrchestratorRunState, work: SessionState): Move {
  const isPaused = work === 'paused_limit';
  if (isPaused && run === 'running') return { kind: 'follow', state: 'paused_limit' };
  if (!isPaused && run === 'paused_limit') return { kind: 'follow', state: 'running' };
  return WAIT;
}

function afterWork(facts: MoveFacts, work: WorkFacts): Move {
  const { step_id, profile_error } = facts;
  const { fetch } = work;
  if (fetch === null) return WAIT;
  if (fetch.kind === 'failed') return fail({ kind: 'branch_fetch_failed', step_id, error: fetch.error });
  if (work.lost_remark !== null && profile_error === null) return replaceLost(work.lost_remark, fetch);
  if (work.state !== 'completed') {
    return fail(profile_error === null ? { kind: 'step_failed', step_id } : { kind: 'profile_unreadable', error: profile_error });
  }
  if (fetch.kind === 'forbidden_mention') return sendBack(facts, work, { kind: 'mention_refused', report: fetch.report });
  return afterHandOver(facts, work);
}

function replaceLost(remark: ReturnReason, fetch: BranchFetch): Move {
  const wasMention = remark.kind === 'mention_refused';
  if (fetch.kind !== 'forbidden_mention') return startNewAgent({ reason: remark, is_return: false, is_settled: wasMention });
  const refused: MentionRefused = { kind: 'mention_refused', report: fetch.report };
  if (wasMention) return startNewAgent({ reason: refused, is_return: false });
  return startNewAgent({ reason: remark, is_return: false, refused_since: refused });
}

function unpublished({ pull_request, commits: { head } }: MoveFacts): Move | null {
  if (pull_request === null) return null;
  if (head === null || !pull_request.has_work) return COMPLETE;
  return pull_request.wanted === head ? null : { kind: 'publish', commit: head };
}

function conflictGoesBack({ pull_request, run_state, commits }: MoveFacts): boolean {
  if (!pull_request?.has_conflict) return false;
  const isReady = run_state === 'waiting_input' || workOutcome(commits) === 'finish';
  return pull_request.may_fix_conflict || !isReady;
}

function afterHandOver(facts: MoveFacts, work: WorkFacts): Move {
  const { profile_error, pull_request, commits } = facts;
  if (profile_error !== null) return fail({ kind: 'profile_unreadable', error: profile_error });
  const open = unpublished(facts);
  if (open !== null) return open;
  if (pull_request?.is_merging) return WAIT;
  if (pull_request?.has_comments) {
    return sendBack(facts, work, { kind: 'request_problem', commit: commits.head, source: 'comments' });
  }
  if (conflictGoesBack(facts)) {
    return sendBack(facts, work, { kind: 'request_problem', commit: commits.head, source: 'conflict' });
  }
  return afterChecks(facts, work);
}

function afterChecks(facts: MoveFacts, work: WorkFacts): Move {
  const { commits } = facts;
  const isOnGitHub = facts.pull_request !== null;
  const outcome = isOnGitHub || facts.is_checked ? workOutcome(commits) : 'finish';
  if (outcome === 'wait_for_checks') return WAIT;
  if (outcome === 'back_to_work') return sendBack(facts, work, { kind: 'checks_failed', commit: commits.head });
  return isOnGitHub || (facts.needs_approval && !facts.approved) ? { kind: 'ask_for_approval' } : COMPLETE;
}

function sendBack(facts: MoveFacts, work: WorkFacts, reason: ReturnReason): Move {
  const { step_id, profile_error, returns } = facts;
  const cause = sourceOf(reason);
  const youAsked = cause === 'comments' || (cause === 'conflict' && facts.pull_request?.may_fix_conflict === true);
  if (returns >= MAX_RETURNS && !youAsked) return fail({ kind: 'rounds_exhausted', step_id, rounds: returns + 1, cause });
  if (profile_error !== null) return fail({ kind: 'profile_unreadable', error: profile_error });
  return work.has_conversation ? { kind: 'continue_work', reason } : startNewAgent({ reason, is_return: true });
}
