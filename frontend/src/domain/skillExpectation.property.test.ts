import fc from 'fast-check';
import { expect, it } from 'vitest';
import { checkSkill, nextChoice, parsePaths, type SkillExpectation, type SkillOutcome } from './skillExpectation';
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
    state: fc.constantFrom('done', 'failed', 'running'),
    used: fc.boolean(),
  }),
  { maxLength: 6 },
);

type Given = typeof runs extends fc.Arbitrary<(infer Item)[]> ? Item : never;

function outcomeByHand(rule: SkillExpectation, { agent, tags, files, projectId, state, used }: Given): SkillOutcome | null {
  const marked = [...rule.agents.notExpected, ...rule.tags.notExpected];
  const wrong = marked.some((value) => [agent, ...tags].includes(value));
  const folders = projectId === 'shop' ? (rule.paths.shop ?? []) : [];
  const conditions = [
    { wanted: rule.agents.expected, found: [agent] },
    { wanted: rule.tags.expected, found: tags },
    { wanted: folders, found: files.map((file) => file.path.replace('/a.ts', '')) },
  ];
  const due = !wrong && conditions.every(({ wanted, found }) => wanted.length === 0 || wanted.some((value) => found.includes(value)));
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
      const checks = checkSkill(SKILL, rule, list, { invocations, agentSkills: { coder: [SKILL], tester: [SKILL] } });
      const outcomes = list.map((run) => checks.find((check) => check.run === run)?.outcome ?? null);
      expect(outcomes).toEqual(given.map((one) => outcomeByHand(rule, one)));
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
