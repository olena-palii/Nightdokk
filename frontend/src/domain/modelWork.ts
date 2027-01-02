import { runModels, type ModelRecord, type ProviderId, type Run, type RunModelId } from './types';
import type { EffortLevel } from './effort';

export interface ModelChoice {
  provider: ProviderId | 'all';
  model: RunModelId | 'all';
  modelVersion: string;
  effort: EffortLevel | 'all';
}

type Work = ModelRecord & Pick<Run, 'effort'>;

export function modelWork(run: Run): readonly Work[] {
  const reached = run.steps.filter((step) => step.state !== 'pending');
  return reached.length > 0 ? reached : [run];
}

export function didWork(work: Work, { provider, model, modelVersion, effort }: ModelChoice): boolean {
  return (
    (provider === 'all' || runModels[work.model].provider === provider) &&
    (model === 'all' || work.model === model) &&
    (modelVersion === 'all' || work.modelVersion === modelVersion) &&
    (effort === 'all' || work.effort === effort)
  );
}

export const choosesModel = ({ provider, model, modelVersion, effort }: ModelChoice) =>
  [provider, model, modelVersion, effort].some((choice) => choice !== 'all');

export function fittingPart(run: Run, filter: ModelChoice): Run {
  const reached = run.steps.filter((step) => step.state !== 'pending');
  if (!choosesModel(filter) || reached.length === 0) return run;
  const steps = reached.filter((step) => didWork(step, filter));
  return { ...run, steps, elapsedSec: steps.reduce((sum, step) => sum + step.minutes, 0) * 60 };
}
