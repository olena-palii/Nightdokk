import { describe, expect, it } from 'vitest';
import { createRun } from '@/mocks/createRun';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { sessionTab } from './sessions';
import type { Run } from './types';

const seed = INITIAL_RUNS[0];
if (!seed) throw new Error('The mock runs are empty');
const run = (kind: Run['kind'], state: 'queued' | 'completed', worktreeRemoved = false) =>
  createRun({ ...seed, kind, status: { state }, worktreeRemoved });

describe('which Sessions tab a run is on', () => {
  it('keeps a finished run active until its worktree is removed', () => {
    expect(sessionTab(run('orchestrator', 'completed'))).toBe('active');
    expect(sessionTab(run('orchestrator', 'completed', true))).toBe('archived');
  });

  it('lists a queued agent, which you have just created, but no queued orchestrator', () => {
    expect(sessionTab(run('job', 'queued'))).toBe('active');
    expect(sessionTab(run('orchestrator', 'queued'))).toBeNull();
  });
});
