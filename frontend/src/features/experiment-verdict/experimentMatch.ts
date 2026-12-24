import { isWorkingRun } from '@/domain/format';
import { runProvider, type ExperimentRecord, type Run } from '@/domain/types';

export function runMatchesExperiment(run: Run, experiment: ExperimentRecord): boolean {
  return (
    isWorkingRun(run) &&
    (run.tags.some((tag) => experiment.issueTags.includes(tag)) ||
      run.steps.some((step) => step.agent !== null && experiment.agentTags.includes(step.agent)) ||
      experiment.agentTags.includes(runProvider(run)))
  );
}
