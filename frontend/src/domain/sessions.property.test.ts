import fc from 'fast-check';
import { expect, it } from 'vitest';
import { createRun } from '@/mocks/createRun';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { sessionKind, sessionTab } from './sessions';
import type { Run } from './types';

const seed = INITIAL_RUNS[0];
if (!seed) throw new Error('The mock runs are empty');

const runs: fc.Arbitrary<Run> = fc
  .record({
    origin: fc.constantFrom<Run['origin']>('nightdokk', 'claude-desktop', 'terminal'),
    category: fc.constantFrom<Run['category'] | null>(null, 'manager', 'blind_test'),
    kind: fc.constantFrom<Run['kind']>('job', 'orchestrator'),
    state: fc.constantFrom('queued' as const, 'running' as const, 'completed' as const, 'cancelled' as const),
    worktreeRemoved: fc.boolean(),
  })
  .map(({ origin, category, kind, state, worktreeRemoved }) => {
    const run = createRun({ ...seed, kind, status: { state }, worktreeRemoved });
    delete run.category;
    return { ...run, ...(origin ? { origin } : {}), ...(category ? { category } : {}) };
  });

it('archives a session exactly when its worktree was removed, unless it never started', () => {
  fc.assert(
    fc.property(runs, (run) => {
      expect(sessionTab(run) === 'archived').toBe(run.worktreeRemoved && run.status.state !== 'queued');
    }),
  );
});

it('gives no kind to a manager bot or an orchestrator run started in Nightdokk, and one to every other run', () => {
  fc.assert(
    fc.property(runs, (run) => {
      const own = (run.origin ?? 'nightdokk') === 'nightdokk';
      const manager = run.category === 'manager';
      const orchestrator = run.category === undefined && run.kind === 'orchestrator';
      expect(sessionKind(run) === null).toBe(own && (manager || orchestrator));
      if (run.origin !== 'nightdokk') expect(sessionKind(run)).toBe('external');
    }),
  );
});
