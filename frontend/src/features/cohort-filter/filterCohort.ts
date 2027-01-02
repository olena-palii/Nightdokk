import { passedGate } from '@/domain/groupComparison';
import { type Run, type SkillInvocations } from '@/domain/types';
import { choosesModel, didWork, modelWork } from '@/domain/modelWork';
import type { CohortFilter } from './cohortTypes';

function runUsedDefinition(run: Run, definition: string, skillInvocations: SkillInvocations): boolean {
  if (run.steps.some((step) => step.agent === definition)) return true;
  const byStep = skillInvocations[run.id];
  if (!byStep) return false;
  return Object.values(byStep).some((list) => list.some((inv) => inv.name === definition));
}

const usedChoice = (run: Run, filter: CohortFilter) => !choosesModel(filter) || modelWork(run).some((work) => didWork(work, filter));

function matchesExtras(run: Run, filter: CohortFilter, skillInvocations: SkillInvocations): boolean {
  if (filter.workflow !== 'all' && run.workflow !== filter.workflow) return false;
  if (filter.definition !== 'all' && !runUsedDefinition(run, filter.definition, skillInvocations)) return false;
  if (filter.passedGate !== 'all' && (run.kind !== 'orchestrator' || !passedGate(run, filter.passedGate))) return false;
  if (filter.tag !== 'all' && !run.tags.includes(filter.tag)) return false;
  return true;
}

export function filterCohort(runs: readonly Run[], filter: CohortFilter, skillInvocations: SkillInvocations = {}): Run[] {
  return runs.filter(
    (run) => (filter.kind === 'all' || run.kind === filter.kind) && matchesExtras(run, filter, skillInvocations) && usedChoice(run, filter),
  );
}
