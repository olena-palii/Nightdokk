import { describe, expect, it } from 'vitest';
import type { ProjectArea } from './projectAreas';
import { ANY, checkStep, nextChoice, type SkillExpectation, type SkillRecords } from './skillExpectation';
import type { Run, RunStep, SkillInvocation } from './types';

const SKILL = 'paint';
const used: SkillInvocation = { version: 1, name: SKILL, minutes: 1, tokens: 1, events: 1, errors: 0 };
const rule: SkillExpectation = {
  agents: { expected: ['coder'], notExpected: ['reviewer'] },
  tags: { expected: ['ui'], notExpected: ['draft'] },
  areas: { expected: ['ui'], notExpected: ['infra'] },
  elsewhere: 'suspicious',
};

const step = (given: Partial<RunStep> = {}) =>
  ({ id: 's1', agent: 'coder', state: 'done', model: 'claude-sonnet-5-5', ...given }) as RunStep;
const run = (given: Partial<Run> = {}) => ({ id: 'r1', projectId: 'blog', tags: ['ui'], files: [], ...given }) as unknown as Run;

interface Given {
  run?: Run;
  step?: RunStep;
  rule?: SkillExpectation;
  areas?: ProjectArea[] | null;
}

const records = (names: SkillInvocation[], areas: ProjectArea[] | null): SkillRecords => ({
  invocations: { r1: { s1: names } },
  agentSkills: { coder: [SKILL] },
  areasOf: () => areas,
});
const check = (names: SkillInvocation[], given: Given = {}) =>
  checkStep(
    SKILL,
    given.rule ?? rule,
    { run: given.run ?? run(), step: given.step ?? step() },
    records(names, given.areas === undefined ? ['ui'] : given.areas),
  );

describe('a skill against its expectation', () => {
  it('tells use as expected from a miss', () => {
    expect(check([used])).toBe('as_expected');
    expect(check([{ ...used, name: 'other' }])).toBe('missed');
  });

  it('needs both the agent and the tag', () => {
    expect(check([], { step: step({ agent: 'reviewer' }) })).toBeNull();
    expect(check([], { run: run({ tags: ['csv'] }) })).toBeNull();
  });

  it('takes an empty list as all', () => {
    const everywhere = { ...rule, agents: ANY, tags: ANY, areas: ANY };
    expect(check([used], { rule: everywhere, run: run({ tags: [] }), step: step({ agent: null }), areas: [] })).toBe('as_expected');
  });

  it('also needs a changed file in an expected area', () => {
    expect(check([], { areas: ['docs', 'ui'] })).toBe('missed');
    expect(check([], { areas: ['docs'] })).toBeNull();
    expect(check([used], { areas: ['docs'] })).toBe('suspicious');
    expect(check([used], { areas: ['ui', 'infra'] })).toBe('forbidden');
  });

  it('expects nothing in an area the project does not have, and skips areas when it has none at all', () => {
    expect(check([], { areas: [] })).toBeNull();
    expect(check([], { areas: null })).toBe('missed');
    expect(check([used], { areas: null, rule: { ...rule, areas: { expected: [], notExpected: ['ui'] } } })).toBe('as_expected');
  });

  it('calls use by an agent or in a run marked as not expected wrong, even when other use is fine', () => {
    const relaxed: SkillExpectation = { ...rule, elsewhere: 'fine' };
    expect(check([used], { rule: relaxed, step: step({ agent: 'reviewer' }) })).toBe('forbidden');
    expect(check([used], { rule: relaxed, run: run({ tags: ['ui', 'draft'] }) })).toBe('forbidden');
    expect(check([used], { rule: relaxed, step: step({ agent: 'tester' }) })).toBeNull();
    expect(check([], { rule: relaxed, run: run({ tags: ['ui', 'draft'] }) })).toBeNull();
  });

  it('calls use elsewhere suspicious only when the rule says so', () => {
    const elsewhere = run({ tags: [] });
    expect(check([used], { run: elsewhere })).toBe('suspicious');
    expect(check([used], { run: elsewhere, rule: { ...rule, elsewhere: 'fine' } })).toBeNull();
  });

  it('calls it a miss only on a finished step of an agent that has the skill, in a run with a record', () => {
    expect(check([], { step: step({ state: 'running' }) })).toBeNull();
    expect(check([], { step: step({ state: 'failed' }) })).toBe('missed');
    expect(check([], { step: step({ agent: 'tester' }), rule: { ...rule, agents: ANY } })).toBe('unavailable');
    expect(check([], { run: run({ id: 'r2' }) })).toBe('unknown');
    expect(check([], { step: step({ model: 'gpt-6.2-sol' }) })).toBe('unknown');
  });
});

it('turns a value from expected to not expected and back to unset', () => {
  const start = { expected: ['tester'], notExpected: [] };
  const once = nextChoice(start, 'coder');
  const twice = nextChoice(once, 'coder');
  expect(once).toEqual({ expected: ['tester', 'coder'], notExpected: [] });
  expect(twice).toEqual({ expected: ['tester'], notExpected: ['coder'] });
  expect(nextChoice(twice, 'coder')).toEqual(start);
});
