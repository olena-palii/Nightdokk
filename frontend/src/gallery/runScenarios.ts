import { createRun } from '@/mocks/createRun';
import type { PullRequestSummary, Run } from '@/domain/types';

function scenario(id: string, title: string, seed: Pick<Run, 'status' | 'stage' | 'now'> & Partial<Run>): Run {
  return createRun({
    id,
    title,
    projectId: 'nightdokk',
    model: 'claude-sonnet',
    modelVersion: '5.6',
    effort: 'medium',
    branch: `demo/${id}`,
    skippedStages: ['reproduce'],
    elapsedSec: 600,
    ...seed,
  });
}

function pullRequest(seed: Partial<PullRequestSummary>): PullRequestSummary {
  return {
    number: 300,
    title: 'Example pull request',
    state: 'open',
    checks: { passed: 7, failed: 0, pending: 0 },
    review: 'none',
    conflict: false,
    unresolvedComments: 0,
    unavailableReason: null,
    ...seed,
  };
}

export const RUN_SCENARIOS: Run[] = [
  scenario('question', 'Waiting for an answer', {
    status: { state: 'waiting_input', reason: 'question' },
    stage: 'reproduce',
    skippedStages: [],
    now: 'Which browser shows the bug?',
    question: 'Which browser shows the bug?',
  }),
  scenario('auth', 'Provider signed out', {
    status: { state: 'waiting_input', reason: 'auth' },
    stage: 'implement',
    now: 'Codex sign-in expired',
    question: 'Codex sign-in expired. Sign in again, then reply to continue.',
  }),
  scenario('rate', 'Rate limit without auto-resume', {
    status: { state: 'waiting_input', reason: 'rate_limit' },
    stage: 'implement',
    now: '5h limit reached, auto-resume is off',
    question: 'The 5h limit was reached. Reply to continue when it resets.',
  }),
  scenario('cost', 'Cost limit reached', {
    status: { state: 'waiting_input', reason: 'cost_limit' },
    stage: 'verify',
    now: 'Used 250k of 250k tokens',
    question: 'The limit of 250k tokens was reached. Raise it and continue?',
  }),
  scenario('time', 'Time limit reached', {
    status: { state: 'waiting_input', reason: 'time_limit' },
    stage: 'refactor',
    now: 'Ran for the full 2h',
    question: 'The 2h time limit was reached. Give it more time?',
  }),
  scenario('blocked', 'Blocked by a missing test account', {
    status: { state: 'waiting_input', reason: 'blocked' },
    stage: 'implement',
    now: 'The import needs a bank test account',
    question: 'Which test account may the import use?',
  }),
  scenario('failed', 'Agent failed', {
    status: { state: 'failed' },
    stage: 'refactor',
    now: 'Container stopped: out of memory',
  }),
  scenario('review', 'Ready for your review', {
    status: { state: 'completed' },
    stage: 'review',
    now: 'Checks passed, report ready',
    pr: pullRequest({ review: 'awaiting_you' }),
  }),
  scenario('conflict', 'Sent back by a merge conflict', {
    status: { state: 'running' },
    stage: 'implement',
    now: 'Merging main and resolving the conflict',
    loops: [{ from: 'ci', to: 'implement', reason: 'Merge conflict with main', atMin: 8, unmet: 'conflict' }],
    pr: pullRequest({ conflict: true }),
  }),
  scenario('conflict-review', 'Merge conflict in review', {
    status: { state: 'completed' },
    stage: 'review',
    now: 'main changed the same lines after the checks passed',
    pr: pullRequest({ review: 'awaiting_you', conflict: true }),
  }),
  scenario('comments', 'Sent back by review comments', {
    status: { state: 'running' },
    stage: 'implement',
    now: 'Answering 2 review comments',
    loops: [{ from: 'ci', to: 'implement', reason: '2 unresolved comments', atMin: 8, unmet: 'comments' }],
    pr: pullRequest({ unresolvedComments: 2 }),
  }),
  scenario('unavailable', 'PR state unavailable', {
    status: { state: 'completed' },
    stage: 'review',
    now: 'GitHub could not be read',
    pr: pullRequest({ review: 'awaiting_you', unavailableReason: 'GitHub did not answer' }),
  }),
  scenario('limit', 'Rate limit with auto-resume', {
    status: { state: 'paused_limit', resumeAt: '14:30' },
    stage: 'implement',
    now: '5h limit reached, resumes 14:30',
  }),
  scenario('starting', 'Agent starting', {
    status: { state: 'provisioning' },
    stage: 'reproduce',
    skippedStages: [],
    now: 'Starting the container',
  }),
  scenario('reproducing', 'Reproducing a bug', {
    status: { state: 'running' },
    stage: 'reproduce',
    skippedStages: [],
    now: 'Writing a failing test',
  }),
  scenario('loop', 'Third attempt after verify', {
    status: { state: 'running' },
    stage: 'implement',
    skippedStages: [],
    now: 'Fixing two failing tests',
    loops: [
      { from: 'verify', to: 'implement', reason: 'Three tests failed', atMin: 3 },
      { from: 'verify', to: 'implement', reason: 'Two tests still fail', atMin: 6 },
    ],
  }),
  scenario('changes', 'Changes requested in review', {
    status: { state: 'running' },
    stage: 'implement',
    now: 'Working on your requested changes',
    loops: [{ from: 'review', to: 'implement', reason: 'You requested changes', atMin: 9 }],
    pr: pullRequest({}),
  }),
  scenario('ci', 'Checks running', {
    status: { state: 'running' },
    stage: 'ci',
    skippedStages: ['reproduce', 'refactor'],
    now: 'Waiting for CI (3 of 7 checks pending)',
    pr: pullRequest({ checks: { passed: 4, failed: 0, pending: 3 } }),
  }),
  scenario('report', 'Preparing the report', {
    status: { state: 'running' },
    stage: 'review',
    now: 'Preparing the review report',
    pr: pullRequest({}),
  }),
  scenario('queued', 'Queued', {
    status: { state: 'queued' },
    stage: 'implement',
    now: 'Plan approved, waiting for a free agent',
    elapsedSec: 0,
  }),
  scenario('paused', 'Paused by you', {
    status: { state: 'paused_user' },
    stage: 'verify',
    now: 'Paused by you',
  }),
  scenario('cancelled', 'Cancelled', {
    status: { state: 'cancelled' },
    stage: 'refactor',
    now: 'Cancelled by you',
  }),
  scenario('merged', 'Merged', {
    status: { state: 'completed' },
    stage: 'review',
    now: 'PR #300 merged',
    pr: pullRequest({ state: 'merged', review: 'approved' }),
  }),
];
