import { describe, expect, it } from 'vitest';
import { finishDay, listedSignal, listedStages, listedStatus, listedTab, listedTrouble, runsOnTab, secondsSoFar } from './listedRuns';
import type { ListedReason, ListedRun, QueueProblem } from './orchestratorRuns';
import type { RunStep } from './runDetails';

const base: ListedRun = {
  id: '4f1c2ad8-0000-4000-8000-000000000001',
  title: 'Fix the login',
  state: 'running',
  stage: 'work',
  skipped_stages: [],
  reason: null,
  approval: null,
  pull_request: null,
  question: null,
  usage: { input_tokens: 10, output_tokens: 5 },
  created_at: '2026-12-01T08:00:00Z',
  started_at: '2026-12-01T08:00:00Z',
  finished_at: null,
  updated_at: '2026-12-01T08:00:00Z',
};
const run = (fields: Partial<ListedRun>): ListedRun => ({ ...base, ...fields });
const failed = (reason: ListedReason) => listedStatus(run({ state: 'failed', reason })).text;

describe('the status of a listed run', () => {
  it('shows the question of a run that asks, and says when the work is ready for you', () => {
    const question = { session_id: 's', id: 2, prompt: 'Which file?' };
    expect(listedStatus(run({ state: 'waiting_input', question }))).toEqual({ lead: 'Answer', text: 'Which file?' });
    expect(listedStatus(run({ state: 'waiting_input', approval: { session_id: 's' } }))).toEqual({
      lead: 'Decide',
      text: 'Ready for your review',
    });
  });

  it('says why a run failed', () => {
    expect(failed({ kind: 'step_failed', step_id: 'plan' })).toBe('The work failed');
    expect(failed({ kind: 'retries_exhausted', step_id: 'plan' })).toBe('The work failed after its retries');
    expect(failed({ kind: 'rounds_exhausted', step_id: 'plan', rounds: 3, cause: 'checks' })).toBe(
      'The work still failed its checks after 3 rounds',
    );
    expect(failed({ kind: 'rounds_exhausted', step_id: 'plan', rounds: 2, cause: 'forbidden_mention' })).toBe(
      'The work still had a secret or a forbidden mention in its commits after 2 rounds',
    );
    expect(failed({ kind: 'launch_failed', step_id: 'plan', error: 'disk full' })).toBe('The work could not start: disk full');
    expect(failed({ kind: 'branch_fetch_failed', step_id: 'plan', error: 'no clone' })).toBe(
      'The work finished, but its commits could not be fetched: no clone',
    );
    expect(failed({ kind: 'profile_unreadable', error: 'bad file' })).toBe('The stored profile of the run could not be read: bad file');
  });

  it('says what holds a run up instead of calling it working', () => {
    expect(listedStatus(run({})).lead).toBe('Work');
    expect(listedStatus(run({ reason: { kind: 'node_unavailable' } }))).toEqual({ lead: null, text: 'Podman is not responding' });
    expect(listedSignal(run({ reason: { kind: 'node_unavailable' } }))).toEqual({ state: 'waiting', label: 'Paused' });
    expect(listedStatus(run({ reason: { kind: 'cancelling' } }))).toEqual({ lead: null, text: 'The agent is being stopped' });
    for (const state of ['running', 'paused_limit'] as const) {
      const offline = run({ state, reason: { kind: 'no_connection' } });
      expect(listedStatus(offline)).toEqual({ lead: null, text: 'Waiting for connection. Continues by itself' });
      expect(listedSignal(offline)).toEqual({ state: 'waiting', label: 'Paused' });
    }
    expect(listedStatus(run({ state: 'paused_limit', reason: { kind: 'signed_out', provider: 'claude' } }))).toEqual({
      lead: null,
      text: 'The AI is signed out. Continues after you sign in',
    });
    const resume_at = '2026-12-01T09:00:00Z';
    expect(listedStatus(run({ state: 'paused_limit', reason: { kind: 'usage_limit', resume_at } })).lead).toMatch(/^Resumes 1 Dec/);
    expect(listedStatus(run({ state: 'paused_limit', reason: { kind: 'retrying', resume_at, error: 'no answer' } })).text).toBe(
      'Will try again: no answer',
    );
    const overloaded = (at: string) =>
      listedStatus(run({ state: 'paused_limit', reason: { kind: 'overloaded', provider: 'claude', resume_at: at } }));
    const text = 'The AI is overloaded. Continues by itself';
    expect(overloaded('2099-12-01T09:00:00Z')).toEqual({ lead: expect.stringMatching(/^Next try after 1 Dec/) as string, text });
    expect(overloaded('2020-12-01T09:00:00Z')).toEqual({ lead: null, text });
  });
});

describe('a queued run', () => {
  const status = (kind: QueueProblem, until: string | null = null) =>
    listedStatus(run({ state: 'queued', reason: { kind: 'held', hold: { kind, message: 'What holds it', until } } }));

  it('says why it waits and until when', () => {
    const limit = status('usage_limit', '2026-12-01T09:00:00Z');
    expect(limit.lead).toMatch(/^Starts after 1 Dec/);
    expect(limit.text).toBe('Waits for a usage limit to reset');
    expect(status('usage_limit')).toEqual({ lead: null, text: 'Paused runs continue first' });
    const overload = status('overloaded', '2026-12-01T09:00:00Z');
    expect(overload.lead).toMatch(/^Starts after 1 Dec/);
    expect(overload.text).toBe('The AI is overloaded. Starts by itself');
    expect(status('overloaded').text).toBe('What holds it');
    expect(status('disk_full').text).toBe('What holds it');
  });

  it('tells a sign-out from the wait for the first run after a sign-in', () => {
    const hold = { kind: 'signed_out' as const, until: null };
    const text = (message: string) => listedStatus(run({ state: 'queued', reason: { kind: 'held', hold: { ...hold, message } } })).text;
    expect(text('Signed out of codex')).toBe('Signed out of codex');
    expect(text('One run tries the sign-in first')).toBe('One run tries the sign-in first');
  });

  it('shows the reason and the time at the top of the opened run', () => {
    const hold = { kind: 'usage_limit' as const, message: 'Used up', until: '2026-12-01T09:00:00Z' };
    const held = run({ state: 'queued', reason: { kind: 'held', hold } });
    const text = expect.stringMatching(/^Waits for a usage limit to reset\. Starts after 1 Dec/) as string;
    expect(listedTrouble(held, [])).toEqual({ tone: 'quiet', text });
    expect(listedTrouble(run({ state: 'queued', reason: null }), [])).toBeNull();
  });

  it('waits for a free place when nothing holds it', () => {
    expect(listedStatus(run({ state: 'queued', reason: null })).text).toBe('Waits for a free place');
  });
});

describe('the trouble of an opened run', () => {
  const step = (id: string, step_id: string, error: string | null) =>
    ({ id, step_id, state: 'failed', reason: { kind: 'session_failed', error } }) as RunStep;

  it('adds the last error of the step that failed', () => {
    const reason: ListedReason = { kind: 'retries_exhausted', step_id: 'plan' };
    const steps = [step('1', 'plan', 'first'), step('2', 'plan', 'no space left'), step('3', 'review', 'other')];
    expect(listedTrouble(run({ state: 'failed', reason }), steps)).toEqual({
      tone: 'danger',
      text: 'The work failed after its retries: no space left',
    });
    expect(listedTrouble(run({ state: 'failed', reason }), [step('1', 'plan', null)])?.text).toBe('The work failed after its retries');
  });

  it.each([
    [{ kind: 'launch_failed', step_id: 'plan', error: 'disk full' }, 'The work could not start: disk full'],
    [
      { kind: 'branch_fetch_failed', step_id: 'plan', error: 'cannot fast-forward' },
      'The work finished, but its commits could not be fetched: cannot fast-forward',
    ],
    [{ kind: 'rounds_exhausted', step_id: 'plan', rounds: 5, cause: 'checks' }, 'The work still failed its checks after 5 rounds'],
  ] as const)('adds no error of an earlier attempt to %o', (reason, text) => {
    expect(listedTrouble(run({ state: 'failed', reason }), [step('1', 'plan', 'container lost')])?.text).toBe(text);
  });

  it('says when a paused run goes on', () => {
    const reason: ListedReason = { kind: 'usage_limit', resume_at: '2026-12-01T09:00:00Z' };
    expect(listedTrouble(run({ state: 'paused_limit', reason }), [])).toEqual({
      tone: 'quiet',
      text: expect.stringMatching(/^Waits for a usage limit to reset\. Resumes 1 Dec/) as string,
    });
  });
});

describe('the list of a tab', () => {
  it('puts failed runs before those that wait, and the latest first in each group', () => {
    const at = (hour: number) => `2026-12-01T0${String(hour)}:00:00Z`;
    const runs = [
      run({ id: 'waits-1', state: 'waiting_input', updated_at: at(1) }),
      run({ id: 'fails-1', state: 'failed', updated_at: at(2) }),
      run({ id: 'waits-2', state: 'waiting_input', updated_at: at(4) }),
      run({ id: 'fails-2', state: 'failed', updated_at: at(3) }),
    ];
    expect(runsOnTab(runs, 'requests').map(({ id }) => id)).toEqual(['fails-2', 'fails-1', 'waits-2', 'waits-1']);
  });

  it('finds a run by its title, its branch and its state', () => {
    const runs = [run({ id: 'aaa', title: 'Fix the login' }), run({ id: 'bbb', title: 'Add a map', state: 'queued' })];
    const found = (term: string) => runsOnTab(runs, 'orchestrators', term).map(({ id }) => id);
    expect(found('login')).toEqual(['aaa']);
    expect(found('nightdokk/bbb')).toEqual(['bbb']);
    expect(found('queued')).toEqual(['bbb']);
  });
});

describe('the stages of a run that is ready for you', () => {
  const ready = run({
    state: 'waiting_input',
    approval: { session_id: 's' },
    stage: 'review',
    skipped_stages: ['agent_review'],
  });

  it('shows that nobody reviewed the change, and that it is your turn', () => {
    const stages = listedStages(ready).map(({ state, note }) => [state, note]);
    expect(stages).toEqual([
      ['done', undefined],
      ['done', undefined],
      ['skipped', 'No agent review yet'],
      ['review_ready', undefined],
    ]);
  });

  it('keeps them after you approve', () => {
    const states = listedStages({ ...ready, state: 'completed', approval: null }).map(({ state }) => state);
    expect(states).toEqual(['done', 'done', 'skipped', 'done']);
  });

  it('stands on a tab of its own, and a question does not', () => {
    const question = { session_id: 's', id: 2, prompt: 'Which file?' };
    expect(listedTab(ready)).toBe('ready');
    expect(listedTab(run({ state: 'waiting_input', question }))).toBe('requests');
    expect(listedSignal(ready)).toEqual({ state: 'review_ready', label: 'Ready for your review' });
    expect(listedSignal(run({ state: 'waiting_input', question }))).toEqual({ state: 'needs_you', label: 'Needs you' });
    expect(runsOnTab([ready], 'ready', 'ready for your').map(({ id }) => id)).toEqual([ready.id]);
  });
});

it('counts the time from the start to the end, or to now while the run works', () => {
  const now = Date.parse('2026-12-01T08:02:00Z');
  expect(secondsSoFar(run({}), now)).toBe(120);
  expect(secondsSoFar(run({ finished_at: '2026-12-01T08:00:30Z' }), now)).toBe(30);
  expect(secondsSoFar(run({ started_at: null }), now)).toBeNull();
});

it('takes the day a run finished, not the day it was created', () => {
  expect(finishDay(run({ finished_at: '2026-12-05T12:00:00Z' }))).toBe('2026-12-05');
});
