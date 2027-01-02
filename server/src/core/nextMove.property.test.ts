import fc from 'fast-check';
import { expect, it } from 'vitest';
import { NOW } from '../test/samples.ts';
import { InvalidDataError } from './model.ts';
import { type Move, type MoveFacts, nextMove, type StartNewAgent, type WorkFacts } from './nextMove.ts';
import { type PullRequestFacts, PullRequestState } from './pullRequests.ts';
import type { OrchestratorRunState, RunFacts } from './run.ts';
import { MAX_RETURNS, type MentionRefused, type ReturnReason } from './runReturns.ts';
import { transitionRun } from './runStages.ts';
import type { BranchFetch } from './session.ts';
import { SessionState } from './stateMachine.ts';

const HEAD = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const ENDED_STATES: SessionState[] = ['completed', 'failed', 'cancelled'];
const DONE: BranchFetch = { kind: 'fetched', at: NOW, head: HEAD };
const BROKEN: BranchFetch = { kind: 'failed', at: NOW, error: 'diverged' };
const REFUSED: BranchFetch = { kind: 'forbidden_mention', at: NOW, report: 'a name' };
const NO_COMMITS: RunFacts = {
  head: null,
  handed_over: new Set(),
  checks_passed: new Map(),
  unchecked: new Set(),
  reviewed: new Set(),
  issues: [],
};
const UNHANDED: RunFacts = { ...NO_COMMITS, head: HEAD };
const UNCHECKED: RunFacts = { ...UNHANDED, handed_over: new Set([HEAD]) };
const GREEN: RunFacts = { ...UNCHECKED, checks_passed: new Map([[HEAD, true]]) };
const RED: RunFacts = { ...UNCHECKED, checks_passed: new Map([[HEAD, false]]) };

const workIn = (state: SessionState, facts: Partial<WorkFacts> = {}): WorkFacts => ({
  state,
  may_still_run: false,
  has_conversation: false,
  lost_remark: null,
  fetch: null,
  ...facts,
});
const COMPLETED = workIn('completed', { fetch: DONE });
const ENDED: MoveFacts = {
  run_state: 'running',
  step_id: 'implement',
  work: COMPLETED,
  returns: 0,
  commits: GREEN,
  is_checked: true,
  needs_approval: true,
  approved: false,
  profile_error: null,
  pull_request: null,
};
const OPEN: PullRequestFacts = {
  state: 'open',
  wanted: HEAD,
  has_work: true,
  has_conflict: false,
  may_fix_conflict: false,
  has_comments: false,
  is_merging: false,
};

const checksFailed = (commit: string | null): ReturnReason => ({ kind: 'checks_failed', commit });
const mentionRefused = (report: string): MentionRefused => ({ kind: 'mention_refused', report });
const requestProblem = (source: 'conflict' | 'comments'): ReturnReason => ({ kind: 'request_problem', commit: HEAD, source });
const LOST = checksFailed(OTHER);
const OLDER_REPORT = mentionRefused('an older report');
const newAgent = (reason: ReturnReason, is_return: boolean): StartNewAgent => ({
  kind: 'start_new_agent',
  reason,
  is_return,
  refused_since: null,
  is_settled: false,
});

const moveOf = (changes: Partial<MoveFacts>): Move => nextMove({ ...ENDED, ...changes });

const pullRequests: fc.Arbitrary<PullRequestFacts> = fc.record({
  state: fc.option(fc.constantFrom(...PullRequestState.options)),
  wanted: fc.constantFrom(null, HEAD, OTHER),
  has_work: fc.boolean(),
  has_conflict: fc.boolean(),
  may_fix_conflict: fc.boolean(),
  has_comments: fc.boolean(),
  is_merging: fc.boolean(),
});
const works: fc.Arbitrary<WorkFacts> = fc.record({
  state: fc.oneof(fc.constantFrom(...SessionState.options), fc.constant('completed' as const)),
  may_still_run: fc.boolean(),
  fetch: fc.constantFrom(null, DONE, DONE, BROKEN, REFUSED),
  has_conversation: fc.boolean(),
  lost_remark: fc.constantFrom(null, null, LOST, OLDER_REPORT),
});
const factsWith = (pull_request: fc.Arbitrary<PullRequestFacts | null>): fc.Arbitrary<MoveFacts> =>
  fc.record({
    run_state: fc.constantFrom('running', 'paused_limit', 'waiting_input'),
    step_id: fc.constant('implement'),
    work: fc.option(works),
    returns: fc.integer({ min: 0, max: MAX_RETURNS + 1 }),
    commits: fc.constantFrom(NO_COMMITS, UNHANDED, UNCHECKED, GREEN, RED),
    is_checked: fc.boolean(),
    needs_approval: fc.boolean(),
    approved: fc.boolean(),
    profile_error: fc.constantFrom(null, null, 'damaged'),
    pull_request,
  });
const withoutGitHub = factsWith(fc.constant(null));
const onGitHub = factsWith(pullRequests);
const anyFacts = factsWith(fc.option(pullRequests));

const TARGETS: Record<Exclude<Move['kind'], 'follow'>, OrchestratorRunState | null> = {
  wait: null,
  publish: null,
  start_work: 'running',
  continue_work: 'running',
  start_new_agent: 'running',
  ask_for_approval: 'waiting_input',
  complete: 'completed',
  cancel: 'cancelled',
  fail: 'failed',
};
const targetOf = (move: Move): OrchestratorRunState | null => (move.kind === 'follow' ? move.state : TARGETS[move.kind]);

it('every move is one the run may make', () => {
  fc.assert(
    fc.property(anyFacts, (facts) => {
      const target = targetOf(nextMove(facts));
      const staysWithYou = facts.run_state === 'waiting_input' && target === 'waiting_input';
      if (target !== null && !staysWithYou) expect(transitionRun(facts.run_state, target)).toBe(target);
    }),
  );
});

it('nothing starts or ends while the agent may still work', () => {
  fc.assert(
    fc.property(anyFacts, (facts) => {
      const { work, pull_request } = facts;
      const hasEnded = work === null || (ENDED_STATES.includes(work.state) && !work.may_still_run);
      const isOverOnGitHub = pull_request?.state === 'closed' || pull_request?.state === 'merged';
      if (!hasEnded && !isOverOnGitHub) expect(['wait', 'follow']).toContain(nextMove(facts).kind);
    }),
  );
});

function expectTakeOver(move: StartNewAgent, work: WorkFacts): void {
  const refused = work.fetch === REFUSED ? mentionRefused('a name') : null;
  const wasMention = work.lost_remark === OLDER_REPORT;
  expect(move.is_settled).toBe(wasMention && refused === null);
  const expected = wasMention && refused !== null ? [refused, null] : [work.lost_remark, refused];
  expect([move.reason, move.refused_since]).toEqual(expected);
}

it('work goes on only for a reason and within the limit', () => {
  fc.assert(
    fc.property(withoutGitHub, (facts) => {
      const move = nextMove(facts);
      const { work } = facts;
      if (move.kind === 'start_work') expect(work).toBeNull();
      if (move.kind !== 'continue_work' && move.kind !== 'start_new_agent') return;
      if (work === null) throw new Error('Work goes on without work');
      expect(facts.profile_error).toBeNull();
      if (move.kind === 'start_new_agent' && !move.is_return) {
        expectTakeOver(move, work);
        return;
      }
      expect(work.state).toBe('completed');
      expect(facts.returns).toBeLessThan(MAX_RETURNS);
      expect(move.kind === 'continue_work').toBe(work.has_conversation);
      if (move.reason.kind === 'checks_failed') expect([facts.is_checked, facts.commits]).toEqual([true, RED]);
      else expect([move.reason, work.fetch]).toEqual([mentionRefused('a name'), REFUSED]);
    }),
  );
});

it('only finished work that is not red is shown or completed', () => {
  fc.assert(
    fc.property(withoutGitHub, (facts) => {
      const move = nextMove(facts);
      if (move.kind !== 'ask_for_approval' && move.kind !== 'complete') return;
      expect([facts.work?.state, facts.work?.fetch]).toEqual(['completed', DONE]);
      if (facts.is_checked) expect([RED, UNCHECKED]).not.toContain(facts.commits);
      expect(move.kind === 'complete').toBe(facts.approved || !facts.needs_approval);
    }),
  );
});

it('a run without work starts it', () => {
  expect(moveOf({ work: null })).toEqual({ kind: 'start_work' });
});

it('a run follows the pause of its agent', () => {
  const paused = workIn('paused_limit');
  expect(moveOf({ work: paused })).toEqual({ kind: 'follow', state: 'paused_limit' });
  expect(moveOf({ work: paused, run_state: 'paused_limit' })).toEqual({ kind: 'wait' });
  const resumed = workIn('running');
  expect(moveOf({ work: resumed, run_state: 'paused_limit' })).toEqual({ kind: 'follow', state: 'running' });
  expect(moveOf({ work: resumed })).toEqual({ kind: 'wait' });
});

it('finished work waits for its container its commits and its checks', () => {
  expect(moveOf({ work: workIn('completed', { may_still_run: true }) })).toEqual({ kind: 'wait' });
  expect(moveOf({ work: workIn('completed') })).toEqual({ kind: 'wait' });
  expect(moveOf({ commits: UNCHECKED })).toEqual({ kind: 'wait' });
});

it('green work is shown and completed once you approve', () => {
  expect(moveOf({})).toEqual({ kind: 'ask_for_approval' });
  expect(moveOf({ approved: true })).toEqual({ kind: 'complete' });
  expect(moveOf({ needs_approval: false })).toEqual({ kind: 'complete' });
  expect(moveOf({ commits: RED, is_checked: false })).toEqual({ kind: 'ask_for_approval' });
});

it('each reason to return to work is named', () => {
  const red = { commits: RED, returns: MAX_RETURNS - 1 };
  const refused = workIn('completed', { fetch: REFUSED });
  expect(moveOf(red)).toEqual(newAgent(checksFailed(HEAD), true));
  expect(moveOf({ ...red, work: refused })).toEqual(newAgent(mentionRefused('a name'), true));
  const knows = { has_conversation: true };
  expect(moveOf({ ...red, work: { ...COMPLETED, ...knows } })).toEqual({ kind: 'continue_work', reason: checksFailed(HEAD) });
  expect(moveOf({ ...red, work: { ...refused, ...knows } })).toEqual({ kind: 'continue_work', reason: mentionRefused('a name') });
});

it('a new agent takes over a lost conversation also in the last round', () => {
  const lost = workIn('failed', { fetch: DONE, has_conversation: true, lost_remark: LOST });
  const inLastRound = (work: WorkFacts, changes: Partial<MoveFacts> = {}) => moveOf({ work, returns: MAX_RETURNS, ...changes });
  expect(inLastRound(lost)).toEqual(newAgent(LOST, false));
  expect(inLastRound({ ...lost, fetch: null })).toEqual({ kind: 'wait' });
  const again = { ...lost, fetch: REFUSED, lost_remark: OLDER_REPORT };
  expect(inLastRound(again)).toEqual(newAgent(mentionRefused('a name'), false));
  expect(inLastRound(lost, { profile_error: 'damaged' }).kind).toBe('fail');
});

it('each reason to fail is named', () => {
  const failed = workIn('failed', { fetch: REFUSED });
  const damaged = { profile_error: 'damaged' };
  const unreadable = { kind: 'fail', reason: { kind: 'profile_unreadable', error: 'damaged' } };
  expect(moveOf({ work: failed })).toEqual({ kind: 'fail', reason: { kind: 'step_failed', step_id: 'implement' } });
  expect(moveOf({ work: failed, ...damaged })).toEqual(unreadable);
  expect(moveOf({ work: { ...failed, fetch: BROKEN } })).toEqual({
    kind: 'fail',
    reason: { kind: 'branch_fetch_failed', step_id: 'implement', error: 'diverged' },
  });
  expect(moveOf(damaged)).toEqual(unreadable);
  expect(moveOf({ commits: RED, returns: 1, ...damaged })).toEqual(unreadable);
  expect(moveOf({ commits: RED, returns: MAX_RETURNS })).toEqual({
    kind: 'fail',
    reason: { kind: 'rounds_exhausted', step_id: 'implement', rounds: 7, cause: 'checks' },
  });
  expect(moveOf({ work: workIn('completed', { fetch: REFUSED }), returns: MAX_RETURNS })).toEqual({
    kind: 'fail',
    reason: { kind: 'rounds_exhausted', step_id: 'implement', rounds: 7, cause: 'forbidden_mention' },
  });
});

it('a failure without the name of its step is refused', () => {
  expect(() => moveOf({ step_id: '', work: workIn('failed', { fetch: DONE }) })).toThrow(InvalidDataError);
});

it('a cancelled agent cancels its run', () => {
  expect(moveOf({ work: workIn('cancelled') })).toEqual({ kind: 'cancel' });
});

it('only github ends a run whose work is on github', () => {
  fc.assert(
    fc.property(onGitHub, (facts) => {
      const move = nextMove(facts);
      if (facts.pull_request?.state === 'merged') expect(move.kind).toBe('complete');
      else if (facts.pull_request?.state === 'closed') expect(move.kind).toBe('cancel');
      else if (move.kind === 'complete') expect(facts.commits.head === null || !facts.pull_request?.has_work).toBe(true);
    }),
  );
});

it('only finished work that github lacks is published', () => {
  fc.assert(
    fc.property(onGitHub, (facts) => {
      const move = nextMove(facts);
      if (move.kind !== 'publish') return;
      expect([facts.work?.state, facts.work?.fetch]).toEqual(['completed', DONE]);
      expect(move.commit).toBe(facts.commits.head);
      expect(facts.pull_request?.wanted).not.toBe(move.commit);
      expect(facts.pull_request?.has_work).toBe(true);
    }),
  );
});

it('a conflict goes back by itself only before the work is ready', () => {
  fc.assert(
    fc.property(onGitHub, (facts) => {
      const move = nextMove(facts);
      if (move.kind !== 'continue_work' && move.kind !== 'start_new_agent') return;
      if (move.reason.kind !== 'request_problem' || move.reason.source !== 'conflict') return;
      expect(facts.pull_request?.has_conflict).toBe(true);
      expect(move.reason.commit).toBe(facts.commits.head);
      const isReady = facts.run_state === 'waiting_input' || facts.commits === GREEN;
      expect(facts.pull_request?.may_fix_conflict === true || !isReady).toBe(true);
    }),
  );
});

it('work on github is shown only when its own commit passed', () => {
  fc.assert(
    fc.property(onGitHub, (facts) => {
      if (nextMove(facts).kind !== 'ask_for_approval') return;
      expect(facts.pull_request?.wanted).toBe(facts.commits.head);
      expect([GREEN, UNHANDED]).toContain(facts.commits);
    }),
  );
});

it('work goes to github waits there and is shown', () => {
  const unpublished = { ...OPEN, state: null, wanted: null };
  expect(moveOf({ commits: UNCHECKED, pull_request: unpublished })).toEqual({ kind: 'publish', commit: HEAD });
  expect(moveOf({ commits: UNCHECKED, pull_request: OPEN })).toEqual({ kind: 'wait' });
  expect(moveOf({ commits: GREEN, pull_request: OPEN })).toEqual({ kind: 'ask_for_approval' });
  const red = moveOf({ commits: RED, pull_request: OPEN, run_state: 'waiting_input' });
  expect(red).toEqual(newAgent(checksFailed(HEAD), true));
  expect(moveOf({ commits: UNCHECKED, pull_request: { ...unpublished, has_work: false } })).toEqual({ kind: 'complete' });
});

it('a conflict waits for you once the work is ready', () => {
  const conflict = { ...OPEN, has_conflict: true };
  const back = newAgent(requestProblem('conflict'), true);
  expect(moveOf({ commits: UNCHECKED, pull_request: conflict })).toEqual(back);
  expect(moveOf({ pull_request: conflict })).toEqual({ kind: 'ask_for_approval' });
  const ready = { run_state: 'waiting_input', pull_request: conflict } as const;
  expect(moveOf(ready)).toEqual({ kind: 'ask_for_approval' });
  const pressed = { ...ready, pull_request: { ...conflict, may_fix_conflict: true } };
  expect(moveOf(pressed)).toEqual(back);
  expect(moveOf({ ...pressed, returns: MAX_RETURNS })).toEqual(back);
  expect(moveOf({ ...ready, commits: RED })).toEqual(newAgent(checksFailed(HEAD), true));
});

it.each(['running', 'waiting_input'] as const)('comments go back at any time and use up no round', (run_state) => {
  const commented = { ...OPEN, has_comments: true, has_conflict: true };
  const move = moveOf({ run_state, pull_request: commented, returns: MAX_RETURNS });
  expect(move).toEqual(newAgent(requestProblem('comments'), true));
});

it('nothing goes back while the merge is on its way', () => {
  const merging = { ...OPEN, is_merging: true, has_comments: true, has_conflict: true };
  expect(moveOf({ commits: RED, pull_request: merging })).toEqual({ kind: 'wait' });
});
