import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { isReadyForYou, isRequest, runTab } from './attention';
import { isListedRun } from './runCounts';
import type { Run } from './types';

const listed = INITIAL_RUNS.filter(isListedRun);
const statuses: fc.Arbitrary<Run['status']> = fc.constantFrom<Run['status']>(
  { state: 'queued' },
  { state: 'provisioning' },
  { state: 'running' },
  { state: 'waiting_input', reason: 'question' },
  { state: 'paused_limit', resumeAt: '03:00' },
  { state: 'paused_user' },
  { state: 'completed' },
  { state: 'failed' },
  { state: 'cancelled' },
);
const runs: fc.Arbitrary<Run> = fc
  .record({ run: fc.constantFrom(...listed), status: statuses, review: fc.constantFrom('awaiting_you', 'approved', 'none') })
  .map(({ run, status, review }) => ({ ...run, status, pr: run.pr ? { ...run.pr, review } : run.pr }));

describe('run tabs', () => {
  it('puts every seeded run on the tab that matches what it waits for', () => {
    for (const run of listed) {
      expect(runTab(run) === 'requests', run.id).toBe(isRequest(run));
      expect(runTab(run) === 'ready', run.id).toBe(isReadyForYou(run) && !isRequest(run));
    }
    expect(new Set(listed.map(runTab))).toEqual(new Set(['requests', 'ready', 'orchestrators', 'done']));
  });

  it('keeps a run on Done only when it has finished and waits for nothing', () => {
    fc.assert(
      fc.property(runs, (run) => {
        const finished = run.status.state === 'completed' || run.status.state === 'cancelled';
        expect(runTab(run) === 'done').toBe(finished && !isReadyForYou(run));
        expect(runTab(run) === 'requests').toBe(run.status.state === 'waiting_input' || run.status.state === 'failed');
      }),
    );
  });
});
