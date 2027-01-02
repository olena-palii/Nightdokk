import fc from 'fast-check';
import { expect, it } from 'vitest';
import { effortLevels } from './effort';
import { fallbackModels, movedItem, nearestEffort, resolveModel, withBlockList, type ModelSettings } from './models';
import { runModelIds, runModels } from './types';

const model = fc.constantFrom(...runModelIds);
const list = fc.uniqueArray(model, { minLength: 1, maxLength: 4 });
const settings: fc.Arbitrary<ModelSettings> = fc.record({ all: list, own: list, row: list }).map(({ all, own, row }) => ({
  blocks: { runs: { all, projects: { p: own } }, managers: { all, projects: {} }, lead: { all, projects: {} } },
  replacements: [{ id: 'row', models: row }],
}));

it('never names the wanted model or one model twice as a fallback, and only models of the row or the default', () => {
  fc.assert(
    fc.property(settings, fc.option(model, { nil: undefined }), fc.constantFrom('p', 'q'), (known, own, project) => {
      const choice = own ?? ('default' as const);
      const wanted = resolveModel(choice, known, 'runs', project);
      const result = fallbackModels(choice, known, 'runs', project);
      const allowed = [...(known.blocks.runs.projects[project] ?? known.blocks.runs.all), ...(known.replacements[0]?.models ?? [])];
      expect(result).not.toContain(wanted);
      expect(new Set(result).size).toBe(result.length);
      expect(result.every((item) => allowed.includes(item))).toBe(true);
    }),
  );
});

it('gives an effort the model has, the same one when it has it', () => {
  fc.assert(
    fc.property(fc.constantFrom(...effortLevels), model, (effort, of) => {
      const { efforts } = runModels[of];
      const result = nearestEffort(effort, efforts);
      expect(efforts).toContain(result);
      if ((efforts as readonly string[]).includes(effort)) expect(result).toBe(effort);
    }),
  );
});

it('moves items without losing or adding any', () => {
  fc.assert(
    fc.property(fc.array(fc.integer()), fc.integer(), fc.integer(), (items, from, to) => {
      expect([...movedItem(items, from, to)].sort((a, b) => a - b)).toEqual([...items].sort((a, b) => a - b));
    }),
  );
});

it('never leaves a block without a model', () => {
  fc.assert(
    fc.property(settings, fc.uniqueArray(model), (known, next) => {
      expect(withBlockList(known, 'runs', null, next).blocks.runs.all.length).toBeGreaterThan(0);
    }),
  );
});
