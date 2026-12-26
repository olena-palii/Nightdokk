import { describe, expect, it } from 'vitest';
import {
  formatRunsQuery,
  holdOrder,
  needsYouCount,
  parseRunsQuery,
  stateLabel,
  titleWithCount,
  tokenTotal,
  visibleRuns,
  whyLine,
  type ListedRun,
} from './orchestratorRuns';

function run(id: string, overrides: Partial<ListedRun> = {}): ListedRun {
  return {
    id,
    title: id,
    state: 'running',
    reason: null,
    stage: 'work',
    current_step_id: null,
    usage: { input_tokens: 0, output_tokens: 0 },
    created_at: '2026-01-01T10:00:00Z',
    started_at: null,
    finished_at: null,
    updated_at: '2026-01-01T10:00:00Z',
    ...overrides,
  };
}

describe('orchestrator runs list', () => {
  it('puts runs that need you before newer runs that do not', () => {
    const runs = [
      run('new', { updated_at: '2026-01-03T10:00:00Z' }),
      run('asks', { state: 'waiting_input', updated_at: '2026-01-01T10:00:00Z' }),
    ];
    expect(visibleRuns(runs, { filter: 'all', sort: 'needs-you' }).map((entry) => entry.id)).toEqual(['asks', 'new']);
  });

  it('counts waiting and failed runs as needing you', () => {
    const runs = [run('a', { state: 'failed' }), run('b', { state: 'waiting_input' }), run('c'), run('d', { state: 'completed' })];
    expect(needsYouCount(runs)).toBe(2);
    expect(titleWithCount('Nightdokk', 2)).toBe('(2) Nightdokk');
    expect(titleWithCount('Nightdokk', 0)).toBe('Nightdokk');
  });

  it('says the failure, the current step or the wait in one line', () => {
    expect(whyLine(run('a', { state: 'failed', reason: { kind: 'step_failed', step_id: 'build' } }), 'live')).toBe('Step build failed');
    expect(whyLine(run('b', { current_step_id: 'review' }), 'live')).toBe('Running in step review');
    expect(whyLine(run('c', { state: 'waiting_input' }), 'live')).toBe('Waiting for your approval');
  });

  it('says that Podman is down, and counts the run as needing you until it answers', () => {
    const down = run('a', { state: 'paused_limit', reason: { kind: 'node_unavailable' } });
    const queued = run('c', { state: 'queued', reason: { kind: 'node_unavailable' } });
    expect(whyLine(down, 'live')).toBe('Podman is not responding');
    expect(whyLine(queued, 'live')).toBe('Podman is not responding');
    const limited = run('b', { state: 'paused_limit', reason: { kind: 'usage_limit', resume_at: '2026-01-01T12:00:00Z' } });
    expect(whyLine(limited, 'live')).toBe('Waiting for a usage limit to reset');
    expect(needsYouCount([down, queued, limited])).toBe(2);
  });

  it('shows the error of work that will be tried again', () => {
    const reason = { kind: 'retrying', resume_at: '2026-01-01T12:00:00Z', error: 'no such image' } as const;
    expect(whyLine(run('a', { state: 'paused_limit', reason }), 'live')).toBe('Will try again: no such image');
  });

  it('names a forbidden mention, not failed checks, when the rounds ran out on it', () => {
    const exhausted = (cause?: 'checks' | 'forbidden_mention') =>
      run('a', { state: 'failed', reason: { kind: 'rounds_exhausted', step_id: 'build', rounds: 5, cause } });
    expect(whyLine(exhausted('forbidden_mention'), 'live')).toBe('Step build still had a forbidden mention in its commits after 5 rounds');
    expect(whyLine(exhausted('checks'), 'live')).toBe('Step build still failed its checks after 5 rounds');
    expect(whyLine(exhausted(), 'live')).toBe('Step build still failed its checks after 5 rounds');
  });

  it('says that the stored profile could not be read', () => {
    const reason = { kind: 'profile_unreadable', error: 'steps: too short' } as const;
    expect(whyLine(run('a', { state: 'failed', reason }), 'live')).toBe(
      'The run could not go on, because its stored profile could not be read: steps: too short',
    );
  });

  it('shows nothing as running without a connection, but keeps finished runs', () => {
    expect(stateLabel(run('a'), 'offline')).toBe('Unknown');
    expect(whyLine(run('a'), 'offline')).toContain('No live connection');
    expect(stateLabel(run('b', { state: 'completed' }), 'offline')).toBe('Done');
  });

  it('leaves a token total out when nothing is recorded', () => {
    expect(tokenTotal(run('a'))).toBeNull();
    expect(tokenTotal(run('b', { usage: { input_tokens: 5, output_tokens: 7 } }))).toBe(12);
  });

  it('keeps the held order and puts new runs after it', () => {
    const fresh = [run('c'), run('a'), run('b')];
    expect(holdOrder(['b', 'a'], fresh).map((entry) => entry.id)).toEqual(['b', 'a', 'c']);
  });

  it('round-trips filter and sort through the address and falls back on unknown values', () => {
    const query = { filter: 'finished', sort: 'tokens' } as const;
    expect(parseRunsQuery(formatRunsQuery(query))).toEqual(query);
    expect(formatRunsQuery({ filter: 'all', sort: 'needs-you' })).toBe('');
    expect(parseRunsQuery('filter=nope&sort=x')).toEqual({ filter: 'all', sort: 'needs-you' });
  });
});
