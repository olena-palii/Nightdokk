import fc from 'fast-check';
import { expect, it } from 'vitest';
import type { ProjectArea } from './projectAreas';
import { checkSkill, nextChoice, type SkillExpectation, type SkillOutcome } from './skillExpectation';
import type { Run } from './types';

const SKILL = 'paint';
const AGENTS = ['coder', 'tester'];
const TAGS = ['ui', 'csv'];
const AREAS: ProjectArea[] = ['ui', 'docs'];
const some = <Value extends string>(values: Value[]) => fc.subarray(values);
const choice = <Value extends string>(values: Value[]) =>
  fc.tuple(some(values), some(values)).map(([expected, others]) => ({
    expected,
    notExpected: others.filter((value) => !expected.includes(value)),
  }));

const rules: fc.Arbitrary<SkillExpectation> = fc.record({
  agents: choice(AGENTS),
  tags: choice(TAGS),
  areas: choice(AREAS),
  elsewhere: fc.constantFrom('fine', 'suspicious'),
});
const runs = fc.array(
  fc.record({
    tags: some(TAGS),
    areas: fc.option(some(AREAS)),
    agent: fc.constantFrom(...AGENTS),
    state: fc.constantFrom('done', 'failed', 'running'),
    used: fc.boolean(),
  }),
  { maxLength: 6 },
);

type Given = typeof runs extends fc.Arbitrary<(infer Item)[]> ? Item : never;

function outcomeByHand(rule: SkillExpectation, { agent, tags, areas, state, used }: Given): SkillOutcome | null {
  const label = (kind: string, values: readonly string[]) => values.map((value) => `${kind}:${value}`);
  const found = [`agent:${agent}`, ...label('tag', tags), ...label('area', areas ?? [])];
  const banned = [
    ...label('agent', rule.agents.notExpected),
    ...label('tag', rule.tags.notExpected),
    ...label('area', rule.areas.notExpected),
  ];
  const wanted = [label('agent', rule.agents.expected), label('tag', rule.tags.expected), label('area', areas ? rule.areas.expected : [])];
  const wrong = found.some((value) => banned.includes(value));
  const due = !wrong && wanted.every((values) => values.length === 0 || values.some((value) => found.includes(value)));
  if (!used) return due && state !== 'running' ? 'missed' : null;
  if (due) return 'as_expected';
  if (wrong) return 'forbidden';
  return rule.elsewhere === 'suspicious' ? 'suspicious' : null;
}

it('gives every step the outcome worked out by hand', () => {
  fc.assert(
    fc.property(rules, runs, (rule, given) => {
      const list = given.map(
        ({ agent, state, ...run }, index) =>
          ({ ...run, id: `r${String(index)}`, steps: [{ id: 's1', agent, state, model: 'claude-sonnet-5-5' }] }) as unknown as Run,
      );
      const item = { version: 1, name: SKILL, minutes: 1, tokens: 1, events: 1, errors: 0 };
      const invocations = Object.fromEntries(given.map(({ used }, index) => [`r${String(index)}`, { s1: used ? [item] : [] }]));
      const areasOf = (run: Run) => given[list.indexOf(run)]?.areas ?? null;
      const checks = checkSkill(SKILL, rule, list, { invocations, agentSkills: { coder: [SKILL], tester: [SKILL] }, areasOf });
      const outcomes = list.map((run) => checks.find((check) => check.run === run)?.outcome ?? null);
      expect(outcomes).toEqual(given.map((one) => outcomeByHand(rule, one)));
    }),
  );
});

it('never holds a value as both expected and not expected', () => {
  fc.assert(
    fc.property(fc.array(fc.constantFrom(...AGENTS)), (clicks) => {
      const { expected, notExpected } = clicks.reduce(nextChoice, { expected: [], notExpected: [] });
      const all = [...expected, ...notExpected];
      expect(new Set(all).size).toBe(all.length);
    }),
  );
});
