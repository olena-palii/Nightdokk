import fc from 'fast-check';
import { describe, it } from 'vitest';
import { createRun } from '@/mocks/createRun';
import { pipelineTrack } from './stages';

const ORDER = ['work', 'checks', 'agent_review', 'review'];
const AT = { reproduce: 0, implement: 0, refactor: 0, verify: 1, ci: 1, review: 2 } as const;

const step = fc.constantFrom('reproduce', 'implement', 'refactor', 'verify', 'ci', 'review');
const loop = fc.record({
  from: fc.constantFrom('verify', 'ci', 'review'),
  to: fc.constant('implement' as const),
  reason: fc.string(),
  atMin: fc.nat(),
});
const run = fc
  .record({ stage: step, state: fc.constantFrom('queued', 'running', 'failed'), loops: fc.array(loop, { maxLength: 6 }) })
  .map(({ stage, state, loops }) =>
    createRun({
      id: 'run-1',
      projectId: 'nightdokk',
      title: 'Example',
      model: 'claude-sonnet',
      effort: 'medium',
      branch: 'fix/example',
      now: '',
      stage,
      status: { state },
      loops,
    }),
  );

describe('pipelineTrack', () => {
  it('lists every stage once, in order', () => {
    fc.assert(
      fc.property(run, (given) => {
        const ids = pipelineTrack(given).map((item) => item.id);
        return ids.join() === ORDER.join();
      }),
    );
  });

  it('shows only the stages before the current one as passed, and none while the run is queued', () => {
    fc.assert(
      fc.property(run, (given) => {
        const queued = given.status.state === 'queued';
        return pipelineTrack(given).every(({ state }, index) => {
          if (queued || index > AT[given.stage]) return state === 'not_started';
          return index === AT[given.stage] ? state !== 'done' && state !== 'not_started' : state === 'done' || state === 'skipped';
        });
      }),
    );
  });

  it('counts every return of the work at one stage', () => {
    fc.assert(
      fc.property(run, (given) => {
        const returns = pipelineTrack(given).map((item) => item.returns);
        return returns.reduce((sum, count) => sum + count, 0) === given.loops.length;
      }),
    );
  });
});
