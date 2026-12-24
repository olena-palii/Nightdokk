import fc from 'fast-check';
import { describe, it } from 'vitest';
import { RUN_STAGES, type ListedState } from './orchestratorRuns';
import { stageItems } from './stages';

const states: ListedState[] = [
  'queued',
  'provisioning',
  'running',
  'waiting_input',
  'paused_limit',
  'paused_user',
  'completed',
  'failed',
  'cancelled',
];

const run = fc.record({ stage: fc.constantFrom(...RUN_STAGES), state: fc.constantFrom(...states) });

describe('stageItems', () => {
  it('lists every stage once, in order', () => {
    fc.assert(
      fc.property(run, (given) => {
        return (
          stageItems(given)
            .map((item) => item.id)
            .join() === RUN_STAGES.join()
        );
      }),
    );
  });

  it('never draws the current stage as done', () => {
    fc.assert(
      fc.property(run, (given) => {
        const at = RUN_STAGES.indexOf(given.stage);
        return stageItems(given)[at]?.state !== 'done';
      }),
    );
  });

  it('shows the stages before the current one as done and the ones after it as not started', () => {
    fc.assert(
      fc.property(run, (given) => {
        const at = RUN_STAGES.indexOf(given.stage);
        return stageItems(given).every((item, index) =>
          index < at ? item.state === 'done' : index > at ? item.state === 'not_started' : true,
        );
      }),
    );
  });
});
