import { passedGate } from '@/domain/groupComparison';
import { runModels, type ModelRecord, type Run, type SkillInvocations } from '@/domain/types';
import type { CohortFilter } from './cohortTypes';

function runUsedDefinition(run: Run, definition: string, skillInvocations: SkillInvocations): boolean {
  if (run.steps.some((step) => step.agent === definition)) return true;
  const byStep = skillInvocations[run.id];
  if (!byStep) return false;
  return Object.values(byStep).some((list) => list.some((inv) => inv.name === definition));
}

type Work = ModelRecord & Pick<Run, 'effort'>;

export function modelWork(run: Run): readonly Work[] {
  const reached = run.steps.filter((step) => step.state !== 'pending');
  return reached.length > 0 ? reached : [run];
}

function didWork(work: Work, { provider, model, modelVersion, effort }: CohortFilter): boolean {
  return (
    (provider === 'all' || runModels[work.model].provider === provider) &&
    (model === 'all' || work.model === model) &&
    (modelVersion === 'all' || work.modelVersion === modelVersion) &&
    (effort === 'all' || work.effort === effort)
  );
}

function countedFor(run: Run, filter: CohortFilter): Run[] {
  if ([filter.provider, filter.model, filter.modelVersion, filter.effort].every((choice) => choice === 'all')) return [run];
  if (!modelWork(run).some((work) => didWork(work, filter))) return [];
  return [{ ...run, steps: run.steps.filter((step) => step.state !== 'pending' && didWork(step, filter)) }];
}

function matchesExtras(run: Run, filter: CohortFilter, skillInvocations: SkillInvocations): boolean {
  if (filter.workflow !== 'all' && run.workflow !== filter.workflow) return false;
  if (filter.definition !== 'all' && !runUsedDefinition(run, filter.definition, skillInvocations)) return false;
  if (filter.passedGate !== 'all' && (run.kind !== 'orchestrator' || !passedGate(run, filter.passedGate))) return false;
  if (filter.tag !== 'all' && !run.tags.includes(filter.tag)) return false;
  return true;
}

export function filterCohort(runs: readonly Run[], filter: CohortFilter, skillInvocations: SkillInvocations = {}): Run[] {
  return runs
    .filter((run) => (filter.kind === 'all' || run.kind === filter.kind) && matchesExtras(run, filter, skillInvocations))
    .flatMap((run) => countedFor(run, filter));
}
