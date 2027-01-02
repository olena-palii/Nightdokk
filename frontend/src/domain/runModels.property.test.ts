import fc from 'fast-check';
import { expect, it } from 'vitest';
import { modelName, runModelIds, runModels } from './runModels';

const model = fc.constantFrom(...runModelIds);

it('names every model with its family, and with its version when there is one', () => {
  fc.assert(
    fc.property(model, fc.stringMatching(/^\d(\.\d)?$/), (id, version) => {
      const family = runModels[id].name.split(' ').at(-1) ?? '';
      expect(modelName(id, null)).toBe(runModels[id].name);
      expect(modelName(id, version)).toContain(version);
      expect(modelName(id, version)).toContain(family);
    }),
  );
});

it('starts every model on an effort that it has', () => {
  fc.assert(
    fc.property(model, (id) => {
      expect(runModels[id].efforts).toContain(runModels[id].defaultEffort);
    }),
  );
});
