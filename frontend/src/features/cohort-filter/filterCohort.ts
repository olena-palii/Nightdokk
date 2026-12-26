import { passedGate } from '@/domain/groupComparison';
import { runProvider, type Run, type SkillInvocations } from '@/domain/types';
import type { CohortFilter } from './cohortTypes';

function runUsedDefinition(run: Run, definition: string, skillInvocations: SkillInvocations): boolean {
  if (run.steps.some((step) => step.agent === definition)) return true;
  const byStep = skillInvocations[run.id];
  if (!byStep) return false;
  return Object.values(byStep).some((list) => list.some((inv) => inv.name === definition));
}

function matchesModel(run: Run, { model, modelVersion }: CohortFilter): boolean {
  return (model === 'all' || run.model === model) && (modelVersion === 'all' || run.modelVersion === modelVersion);
}

function matchesCore(run: Run, filter: CohortFilter): boolean {
  if (filter.provider !== 'all' && runProvider(run) !== filter.provider) return false;
  if (!matchesModel(run, filter)) return false;
  if (filter.effort !== 'all' && run.effort !== filter.effort) return false;
  if (filter.kind !== 'all' && run.kind !== filter.kind) return false;
  return true;
}

function matchesExtras(run: Run, filter: CohortFilter, skillInvocations: SkillInvocations): boolean {
  if (filter.workflow !== 'all' && run.workflow !== filter.workflow) return false;
  if (filter.definition !== 'all' && !runUsedDefinition(run, filter.definition, skillInvocations)) return false;
  if (filter.passedGate !== 'all' && (run.kind !== 'orchestrator' || !passedGate(run, filter.passedGate))) return false;
  if (filter.tag !== 'all' && !run.tags.includes(filter.tag)) return false;
  return true;
}

export function filterCohort(runs: readonly Run[], filter: CohortFilter, skillInvocations: SkillInvocations = {}): Run[] {
  return runs.filter((run) => matchesCore(run, filter) && matchesExtras(run, filter, skillInvocations));
}
