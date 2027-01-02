import { modelName, runModelIds, runModels, type ProviderId, type Run, type RunModelId } from '@/domain/types';
import type { CohortFilter } from './cohortTypes';
import { modelWork } from '@/domain/modelWork';

type ModelChoice = Pick<CohortFilter, 'model' | 'modelVersion'>;

export function modelValue({ model, modelVersion }: ModelChoice): string {
  return modelVersion === 'all' ? model : `${model}@${modelVersion}`;
}

export function modelChoice(value: string): ModelChoice {
  const [model = 'all', modelVersion = 'all'] = value.split('@');
  return { model: model as RunModelId | 'all', modelVersion };
}

function versionsOf(model: RunModelId, runs: readonly Run[], chosen: ModelChoice): string[] {
  const versions = runs.flatMap(modelWork).flatMap((work) => (work.model === model && work.modelVersion ? [work.modelVersion] : []));
  if (chosen.model === model && chosen.modelVersion !== 'all') versions.push(chosen.modelVersion);
  return [...new Set(versions)].sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
}

export function cohortModelOptions(provider: ProviderId | 'all', runs: readonly Run[], chosen: ModelChoice) {
  const models = runModelIds.filter((id) => provider === 'all' || runModels[id].provider === provider);
  return [
    { value: 'all', label: 'All models' },
    ...models.flatMap((model) => [
      { value: model, label: runModels[model].name },
      ...versionsOf(model, runs, chosen).map((version) => ({ value: `${model}@${version}`, label: modelName(model, version) })),
    ]),
  ];
}
