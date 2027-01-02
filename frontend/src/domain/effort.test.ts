import { expect, it } from 'vitest';
import { INITIAL_STAGE_DEFINITIONS } from '@/mocks/stageDefinitions';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { effortLabel } from './effort';
import { runModels } from './types';

it('writes an effort level with a capital letter', () => expect(effortLabel('medium')).toBe('Medium'));

it('starts every model at an effort it supports', () => {
  const wrong = Object.entries(runModels).filter(([, model]) => !(model.efforts as readonly string[]).includes(model.defaultEffort));
  expect(wrong).toEqual([]);
});

it('gives every mock run, step and stage step an effort its model supports', () => {
  const supported = (model: keyof typeof runModels, effort: string) => (runModels[model].efforts as readonly string[]).includes(effort);
  const runs = INITIAL_RUNS.flatMap((run) => [
    { where: run.id, model: run.model, effort: run.effort },
    ...run.steps.map((step) => ({ where: `${run.id}/${step.id}`, model: step.model, effort: step.effort })),
  ]);
  const stageSteps = INITIAL_STAGE_DEFINITIONS.flatMap((stage) =>
    stage.versions.flatMap((version) =>
      version.steps.map((step) => ({
        where: `${stage.id}/${step.id}`,
        model: step.model === 'default' ? ('claude-opus' as const) : step.model,
        effort: step.effort,
      })),
    ),
  );
  const wrong = [...runs, ...stageSteps].filter((item) => !supported(item.model, item.effort)).map((item) => item.where);
  expect(wrong).toEqual([]);
});
