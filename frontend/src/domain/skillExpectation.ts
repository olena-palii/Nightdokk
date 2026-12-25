import { runModels, type Run, type RunStep, type SkillInvocations } from './types';

export interface Choice {
  expected: readonly string[];
  notExpected: readonly string[];
}

export interface SkillExpectation {
  agents: Choice;
  tags: Choice;
  paths: Readonly<Record<string, readonly string[]>>;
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
}

export const ANY: Choice = { expected: [], notExpected: [] };

export const EVERYWHERE: SkillExpectation = { agents: ANY, tags: ANY, paths: {}, elsewhere: 'fine' };

export function nextChoice({ expected, notExpected }: Choice, value: string): Choice {
  const without = (list: readonly string[]) => list.filter((item) => item !== value);
  if (expected.includes(value)) return { expected: without(expected), notExpected: [...without(notExpected), value] };
  if (notExpected.includes(value)) return { expected, notExpected: without(notExpected) };
  return { expected: [...expected, value], notExpected };
}

const allows = ({ expected }: Choice, values: readonly string[]) =>
  expected.length === 0 || values.some((value) => expected.includes(value));

const forbids = ({ notExpected }: Choice, values: readonly string[]) => values.some((value) => notExpected.includes(value));

const agentOf = (step: RunStep) => (step.agent === null ? [] : [step.agent]);

function isInside(file: string, path: string): boolean {
  return file === path || file.startsWith(`${path}/`);
}

export function parsePaths(text: string): string[] {
  const paths = text.split(',').map((part) =>
    part
      .trim()
      .replace(/^\.?\/+/, '')
      .replace(/\/(\*\*?)?$/, ''),
  );
  return [...new Set(paths.filter((path) => path !== '' && path !== '.'))];
}

function changesNamedFiles(rule: SkillExpectation, run: Run): boolean {
  const paths = rule.paths[run.projectId] ?? [];
  return paths.length === 0 || run.files.some((file) => paths.some((path) => isInside(file.path, path)));
}

export function isForbidden(rule: SkillExpectation, run: Run, step: RunStep): boolean {
  return forbids(rule.agents, agentOf(step)) || forbids(rule.tags, run.tags);
}

export function isExpected(rule: SkillExpectation, run: Run, step: RunStep): boolean {
  if (isForbidden(rule, run, step)) return false;
  return allows(rule.agents, agentOf(step)) && allows(rule.tags, run.tags) && changesNamedFiles(rule, run);
}

function outcomeWithoutUse(skill: string, run: Run, step: RunStep, records: SkillRecords): SkillOutcome {
  const recorded = Object.hasOwn(records.invocations, run.id) && runModels[step.model].provider === 'claude';
  if (!recorded) return 'unknown';
  return step.agent !== null && records.agentSkills[step.agent]?.includes(skill) ? 'missed' : 'unavailable';
}

function outcomeOfUse(rule: SkillExpectation, run: Run, step: RunStep): SkillOutcome | null {
  if (isExpected(rule, run, step)) return 'as_expected';
  if (isForbidden(rule, run, step)) return 'forbidden';
  return rule.elsewhere === 'suspicious' ? 'suspicious' : null;
}

export function checkStep(skill: string, rule: SkillExpectation, { run, step }: StepOfRun, records: SkillRecords): SkillOutcome | null {
  const used = records.invocations[run.id]?.[step.id]?.some((item) => item.name === skill) ?? false;
  if (used) return outcomeOfUse(rule, run, step);
  const finished = step.state === 'done' || step.state === 'failed';
  return finished && isExpected(rule, run, step) ? outcomeWithoutUse(skill, run, step, records) : null;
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
