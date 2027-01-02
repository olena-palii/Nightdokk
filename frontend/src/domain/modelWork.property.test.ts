import fc from 'fast-check';
import { expect, it } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { choosesModel, didWork, fittingPart, type ModelChoice } from './modelWork';
import { runModelIds } from './types';

const choice: fc.Arbitrary<ModelChoice> = fc.record({
  provider: fc.constantFrom('all', 'claude', 'codex'),
  model: fc.constantFrom('all', ...runModelIds),
  modelVersion: fc.constant('all'),
  effort: fc.constantFrom('all', 'low', 'medium', 'high'),
});

it('keeps of any run only steps of that run that fit the choice, and their time', () => {
  fc.assert(
    fc.property(fc.constantFrom(...INITIAL_RUNS), choice, (run, filter) => {
      const part = fittingPart(run, filter);
      if (!choosesModel(filter) || run.steps.every((step) => step.state === 'pending')) {
        expect(part).toBe(run);
        return;
      }
      expect(part.steps.every((step) => run.steps.includes(step) && step.state !== 'pending' && didWork(step, filter))).toBe(true);
      expect(part.elapsedSec).toBe(part.steps.reduce((sum, step) => sum + step.minutes, 0) * 60);
    }),
  );
});
