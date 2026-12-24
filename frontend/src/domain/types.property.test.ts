import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { runModelIds, runModels, runProvider } from './types';

const model = fc.constantFrom(...runModelIds);

describe('runProvider', () => {
  it('names the provider the run model is registered under, one of the known three', () => {
    fc.assert(
      fc.property(model, (id) => {
        expect(runProvider({ model: id })).toBe(runModels[id].provider);
        expect(['claude', 'codex', 'antigravity']).toContain(runProvider({ model: id }));
      }),
    );
  });

  it('only ever defaults a model to an effort it offers', () => {
    fc.assert(
      fc.property(model, (id) => {
        const efforts: readonly string[] = runModels[id].efforts;
        expect(efforts).toContain(runModels[id].defaultEffort);
      }),
    );
  });
});
