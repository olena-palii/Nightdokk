import { modelName, runModelIds, runModels, type ProviderId, type Run, type RunModelId } from '@/domain/types';
import type { CohortFilter } from './cohortTypes';

type ModelChoice = Pick<CohortFilter, 'model' | 'modelVersion'>;

export function modelValue({ model, modelVersion }: ModelChoice): string {
  return modelVersion === 'all' ? model : `${model}@${modelVersion}`;
}

export function modelChoice(value: string): ModelChoice {
  const [model = 'all', modelVersion = 'all'] = value.split('@');
  return { model: model as RunModelId | 'all', modelVersion };
}

function versionsOf(model: RunModelId, runs: readonly Run[]): string[] {
  const versions = runs.flatMap((run) => (run.model === model && run.modelVersion ? [run.modelVersion] : []));
  return [...new Set(versions)].sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
}

export function cohortModelOptions(provider: ProviderId | 'all', runs: readonly Run[]) {
  const models = runModelIds.filter((id) => provider === 'all' || runModels[id].provider === provider);
  return [
    { value: 'all', label: 'All models' },
    ...models.flatMap((model) => [
      { value: model, label: runModels[model].name },
      ...versionsOf(model, runs).map((version) => ({ value: `${model}@${version}`, label: modelName(model, version) })),
    ]),
  ];
}
