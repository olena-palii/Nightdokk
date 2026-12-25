import { runModels, type Run, type RunStep, type SkillInvocations } from './types';

export const PROJECT_AREA_NAMES = ['ui', 'backend', 'data', 'infra', 'docs'] as const;
export type ProjectArea = (typeof PROJECT_AREA_NAMES)[number];

export interface Choice {
  expected: readonly string[];
  notExpected: readonly string[];
}

export interface SkillExpectation {
  agents: Choice;
  tags: Choice;
  areas: Choice;
  elsewhere: 'fine' | 'suspicious';
}

export type SkillExpectations = Readonly<Record<string, SkillExpectation>>;

export type SkillOutcome = 'as_expected' | 'missed' | 'suspicious' | 'forbidden' | 'unavailable' | 'unknown';

interface StepOfRun {
  run: Run;
  step: RunStep;
}

export interface SkillCheck extends StepOfRun {
  outcome: SkillOutcome;
}

export interface SkillRecords {
  invocations: SkillInvocations;
  agentSkills: Readonly<Record<string, readonly string[]>>;
  areasOf: (run: Run) => readonly ProjectArea[] | null;
}

export const ANY: Choice = { expected: [], notExpected: [] };

export const EVERYWHERE: SkillExpectation = { agents: ANY, tags: ANY, areas: ANY, elsewhere: 'fine' };

export function nextChoice({ expected, notExpected }: Choice, value: string): Choice {
  const without = (list: readonly string[]) => list.filter((item) => item !== value);
  if (expected.includes(value)) return { expected: without(expected), notExpected: [...without(notExpected), value] };
  if (notExpected.includes(value)) return { expected, notExpected: without(notExpected) };
  return { expected: [...expected, value], notExpected };
}

const allows = ({ expected }: Choice, values: readonly string[]) =>
  expected.length === 0 || values.some((value) => expected.includes(value));

const forbids = ({ notExpected }: Choice, values: readonly string[]) => values.some((value) => notExpected.includes(value));

type Condition = readonly [Choice, readonly string[]];

function conditionsOf(rule: SkillExpectation, { run, step }: StepOfRun, { areasOf }: SkillRecords): Condition[] {
  const areas = areasOf(run);
  return [[rule.agents, step.agent === null ? [] : [step.agent]], [rule.tags, run.tags], ...(areas ? [[rule.areas, areas] as const] : [])];
}

function outcomeWithoutUse(skill: string, run: Run, step: RunStep, records: SkillRecords): SkillOutcome {
  const recorded = Object.hasOwn(records.invocations, run.id) && runModels[step.model].provider === 'claude';
  if (!recorded) return 'unknown';
  return step.agent !== null && records.agentSkills[step.agent]?.includes(skill) ? 'missed' : 'unavailable';
}

function outcomeOfUse(rule: SkillExpectation, { expected, forbidden }: Record<'expected' | 'forbidden', boolean>): SkillOutcome | null {
  if (expected) return 'as_expected';
  if (forbidden) return 'forbidden';
  return rule.elsewhere === 'suspicious' ? 'suspicious' : null;
}

export function checkStep(skill: string, rule: SkillExpectation, { run, step }: StepOfRun, records: SkillRecords): SkillOutcome | null {
  const conditions = conditionsOf(rule, { run, step }, records);
  const forbidden = conditions.some(([choice, values]) => forbids(choice, values));
  const expected = !forbidden && conditions.every(([choice, values]) => allows(choice, values));
  const used = records.invocations[run.id]?.[step.id]?.some((item) => item.name === skill) ?? false;
  if (used) return outcomeOfUse(rule, { expected, forbidden });
  const finished = step.state === 'done' || step.state === 'failed';
  return finished && expected ? outcomeWithoutUse(skill, run, step, records) : null;
}

export function checkSkill(skill: string, rule: SkillExpectation, runs: readonly Run[], records: SkillRecords): SkillCheck[] {
  return runs.flatMap((run) =>
    run.steps.flatMap((step) => {
      const outcome = checkStep(skill, rule, { run, step }, records);
      return outcome ? [{ run, step, outcome }] : [];
    }),
  );
}

const TO_CHECK: readonly SkillOutcome[] = ['forbidden', 'missed', 'suspicious'];

export const needsLook = ({ outcome }: Pick<SkillCheck, 'outcome'>) => TO_CHECK.includes(outcome);
