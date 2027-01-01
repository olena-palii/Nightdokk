import fc from 'fast-check';
import { expect, it } from 'vitest';
import { runFields } from '../test/samples.ts';
import { create } from './model.ts';
import { OrchestratorRun, OrchestratorRunState } from './run.ts';

it('a workflow run keeps a failure only when it failed or was cancelled after', () => {
  fc.assert(
    fc.property(fc.constantFrom(...OrchestratorRunState.options), fc.boolean(), (state, hasFailure) => {
      const failure = hasFailure ? ({ kind: 'step_failed', step_id: 'step' } as const) : null;
      const make = () => create(OrchestratorRun, { ...runFields, state, failure });
      if (hasFailure && state !== 'failed' && state !== 'cancelled') expect(make).toThrow('only be set when the run failed');
      else expect(make().failure).toEqual(failure);
    }),
  );
});
