import fc from 'fast-check';
import { expect, it } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { roleStarts } from './roleStarts';
import { stageIds, type Run, type RunStep } from './types';

const [seed] = INITIAL_RUNS;
if (!seed) throw new Error('No seed run');

const step: fc.Arbitrary<RunStep> = fc.record({
  id: fc.uuid(),
  stage: fc.constantFrom(...stageIds),
  agent: fc.constantFrom('coder', 'tester', null),
  attempts: fc.nat(4),
  label: fc.constant('Step'),
  model: fc.constant('claude-sonnet' as const),
  modelVersion: fc.constant(null),
  effort: fc.constant('medium' as const),
  state: fc.constant('done' as const),
  minutes: fc.constant(1),
  tokens: fc.constant(1),
  costUsd: fc.constant(null),
});
const run: fc.Arbitrary<Run> = fc
  .record({
    status: fc.record({ state: fc.constantFrom('completed' as const, 'failed' as const, 'running' as const) }),
    steps: fc.array(step, { maxLength: 6 }),
  })
  .map((fields) => ({ ...seed, ...fields }));

it('counts every start in Work of a finished run once, and no role in more runs than there are', () => {
  fc.assert(
    fc.property(fc.array(run, { maxLength: 12 }), (runs) => {
      const finished = runs.filter(({ status }) => status.state !== 'running');
      const work = finished
        .flatMap(({ steps }) => steps)
        .filter(({ stage }) => stage && ['reproduce', 'implement', 'refactor'].includes(stage));
      const rows = roleStarts(runs);
      expect(rows.reduce((sum, row) => sum + row.starts, 0)).toBe(work.reduce((sum, { attempts }) => sum + attempts, 0));
      expect(rows.map((row) => row.role)).toEqual(['reproduce', 'implement', 'refactor']);
      for (const row of rows) {
        expect(row.runs).toBeLessThanOrEqual(finished.length);
        expect(row.starts).toBeGreaterThanOrEqual(row.runs);
      }
    }),
  );
});
