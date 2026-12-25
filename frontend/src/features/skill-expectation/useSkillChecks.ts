import { useMemo } from 'react';
import { checkSkill, checkStep, type SkillCheck, type SkillOutcome, type SkillRecords } from '@/domain/skillExpectation';
import type { Run, RunStep } from '@/domain/types';
import { useInsightsStore } from '@/store/insights';
import { useLibraryStore } from '@/store/library';
import { useRunsStore } from '@/store/runs';

function useSkillRecords(): SkillRecords {
  const { skillInvocations } = useInsightsStore();
  const { agentSkills, areasOf } = useLibraryStore();
  return useMemo(() => ({ invocations: skillInvocations, agentSkills, areasOf }), [skillInvocations, agentSkills, areasOf]);
}

export function useSkillChecks(name: string): SkillCheck[] {
  const { runs } = useRunsStore();
  const rule = useLibraryStore().skillExpectations[name];
  const records = useSkillRecords();
  return useMemo(() => (rule ? checkSkill(name, rule, runs, records) : []), [name, rule, runs, records]);
}

export function useStepOutcomes(run: Run, step: RunStep): Map<string, SkillOutcome> {
  const { skillExpectations } = useLibraryStore();
  const records = useSkillRecords();
  const outcomes = new Map<string, SkillOutcome>();
  for (const [name, rule] of Object.entries(skillExpectations)) {
    const outcome = checkStep(name, rule, { run, step }, records);
    if (outcome) outcomes.set(name, outcome);
  }
  return outcomes;
}
