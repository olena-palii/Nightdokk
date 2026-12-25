import fc from 'fast-check';
import { expect, it } from 'vitest';
import { checkSkill, isExpected, isForbidden, needsLook, nextChoice, parsePaths, type SkillExpectation } from './skillExpectation';
import type { Run } from './types';

const SKILL = 'paint';
const AGENTS = ['coder', 'tester'];
const TAGS = ['ui', 'csv'];
const PATHS = ['web', 'api'];
const some = (values: string[]) => fc.subarray(values);
const choice = (values: string[]) =>
  fc.tuple(some(values), some(values)).map(([expected, others]) => ({
    expected,
    notExpected: others.filter((value) => !expected.includes(value)),
  }));

const rules: fc.Arbitrary<SkillExpectation> = fc.record({
  agents: choice(AGENTS),
  tags: choice(TAGS),
  paths: fc.record({ shop: some(PATHS) }),
  elsewhere: fc.constantFrom('fine', 'suspicious'),
});
const runs = fc.array(
  fc.record({
    projectId: fc.constantFrom('shop', 'blog'),
    tags: some(TAGS),
    files: some(PATHS).map((paths) => paths.map((path) => ({ path: `${path}/a.ts`, added: 1, removed: 0, uncommitted: false }))),
    agent: fc.constantFrom(...AGENTS),
    state: fc.constantFrom('done', 'running'),
    used: fc.boolean(),
  }),
  { maxLength: 6 },
);

it('names a miss only without use and a wrong use only where it is not expected', () => {
  fc.assert(
    fc.property(rules, runs, (rule, given) => {
      const list = given.map(
        ({ agent, state, ...run }, index) =>
          ({ ...run, id: `r${String(index)}`, steps: [{ id: 's1', agent, state, model: 'claude-sonnet-5-5' }] }) as unknown as Run,
      );
      const item = { version: 1, name: SKILL, minutes: 1, tokens: 1, events: 1, errors: 0 };
      const invocations = Object.fromEntries(given.map(({ used }, index) => [`r${String(index)}`, { s1: used ? [item] : [] }]));
      const checks = checkSkill(SKILL, rule, list, { invocations, agentSkills: { coder: [SKILL], tester: [SKILL] } });
      for (const check of checks) {
        const used = given[list.indexOf(check.run)]?.used;
        expect(used).toBe(check.outcome !== 'missed');
        expect(isExpected(rule, check.run, check.step)).toBe(check.outcome === 'as_expected' || check.outcome === 'missed');
        expect(isForbidden(rule, check.run, check.step)).toBe(check.outcome === 'forbidden');
        expect(needsLook(check)).toBe(check.outcome !== 'as_expected');
      }
    }),
  );
});

it('reads its own paths back unchanged', () => {
  fc.assert(
    fc.property(fc.string(), (text) => {
      const paths = parsePaths(text.replaceAll('/', '').replaceAll('*', ''));
      expect(parsePaths(paths.join(', '))).toEqual(paths);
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
