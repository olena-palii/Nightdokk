import { expect, it } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import type { CompanyAccount } from './companies';
import { agentsAtWork, runsWaitingForALimit, standInFor, withCompanyReasons, withDefaultModels } from './companyRuns';
import type { ModelSettings } from './models';
import type { ProviderId, ProviderLimit, Run, RunStatus, RunStep } from './types';

const accounts = (changed: ProviderId, change: Partial<CompanyAccount>): CompanyAccount[] =>
  (['claude', 'codex', 'antigravity'] as const).map((provider) => ({
    provider,
    plan: 'Max',
    on: true,
    signedIn: true,
    ...(provider === changed ? change : {}),
  }));

const rulesWith = (all: ModelSettings['blocks']['runs']['all'], row: ModelSettings['replacements'][number]['models'] = []) => {
  const block = { all, projects: {} };
  return { models: { blocks: { runs: block, managers: block, lead: block }, replacements: [{ id: 'row', models: row }] }, waitMin: 30 };
};
const backup = rulesWith(['claude-opus'], ['claude-sonnet', 'gpt-sol']);
const noBackup = rulesWith(['claude-sonnet']);

function run(status: RunStatus, change: Partial<Run> = {}): Run {
  const seed = INITIAL_RUNS.find(({ id }) => id === 'run-127');
  if (!seed) throw new Error('Missing run run-127');
  return { ...seed, status, model: 'claude-sonnet', steps: [], now: 'Before', ...change };
}

const step = (change: Partial<RunStep>): RunStep => ({
  id: 's',
  stage: 'work',
  label: 'Step',
  model: 'claude-sonnet',
  modelVersion: null,
  effort: 'max',
  agent: 'coder',
  state: 'waiting',
  attempts: 1,
  minutes: 1,
  tokens: 1,
  costUsd: null,
  ...change,
});

const waiting: RunStatus = { state: 'paused_limit', resumeAt: '14:45' };
const running: RunStatus = { state: 'running' };
const noLimit = (provider: ProviderId, resets: string, until: string): ProviderLimit => ({
  provider,
  windows: null,
  reachedResetsIn: resets,
  reachedUntil: until,
});

const shown = (one: Run, known: CompanyAccount[], rules = backup, limits: ProviderLimit[] = []) => {
  const [result] = withCompanyReasons([one], { accounts: known, limits }, rules);
  return [result?.status.state, result?.model, result?.now];
};

const on = accounts('claude', {});
const off = accounts('claude', { on: false });

it('lets an agent that works finish when its company is switched off', () => {
  expect(shown(run(running), off)).toEqual(['running', 'claude-sonnet', 'Before']);
});

it('gives waiting work of a company that is off to a replacement, or lets it wait', () => {
  expect(shown(run(waiting), off)).toEqual(['running', 'gpt-sol', 'Claude is off, so GPT Sol goes on with the step']);
  expect(shown(run(waiting), off, noBackup)).toEqual(['paused_limit', 'claude-sonnet', 'Claude is off. Waits until you switch it on']);
});

it('takes the default of the block when no replacement can work', () => {
  const rules = rulesWith(['gemini-neon'], ['claude-sonnet', 'gpt-sol']);
  const known = off.map((item) => (item.provider === 'codex' ? { ...item, signedIn: false } : item));
  expect(shown(run(waiting), known, rules)[1]).toBe('gemini-neon');
});

it('sends an agent on Default to the fallbacks of the default, not to the replacements', () => {
  const rules = rulesWith(['claude-opus', 'gemini-neon'], ['claude-opus', 'gpt-sol']);
  const one = run(waiting, { model: 'claude-opus', steps: [step({ model: 'claude-opus', onDefault: true })] });
  expect(shown(one, off, rules)[1]).toBe('gemini-neon');
});

it('waits when the limit is full again in 30 minutes, and moves the work when it takes longer', () => {
  expect(shown(run(waiting), on, backup, [noLimit('claude', '30m', '19:40')])).toEqual(['paused_limit', 'claude-sonnet', 'Before']);
  expect(shown(run(running), on, backup, [noLimit('claude', '1h 5m', '20:10')])).toEqual([
    'running',
    'gpt-sol',
    'Claude has no limit left until 20:10, so GPT Sol goes on with the step',
  ]);
});

it('waits for the limit that is full first when no model can work', () => {
  const limits = [noLimit('claude', '9h', '06:00'), noLimit('codex', '2h', '23:00')];
  expect(shown(run(waiting), on, backup, limits)).toEqual([
    'paused_limit',
    'claude-sonnet',
    'Claude has no limit left. GPT Sol goes on at 23:00',
  ]);
});

it('records whom a step stands in for, and gives it the nearest effort of the new model', () => {
  const one = run(waiting, { steps: [step({})] });
  const [result] = withCompanyReasons([one], { accounts: off, limits: [] }, backup);
  expect(result?.steps[0]).toMatchObject({ model: 'gpt-sol', effort: 'xhigh', fallbackFor: 'claude-sonnet', fallbackWhy: 'off' });
  expect(agentsAtWork([result ?? one], 'codex')).toBe(1);
});

it('lets a blind test wait instead of handing its work over', () => {
  const blind = run(waiting, { category: 'blind_test' });
  expect(shown(blind, off)).toEqual(['paused_limit', 'claude-sonnet', 'Before']);
});

it('lists the runs that wait for a limit with no model to take over', () => {
  const limits = [noLimit('claude', '9h', '06:00')];
  const companies = { accounts: on, limits };
  expect(runsWaitingForALimit([run(waiting)], companies, noBackup)).toHaveLength(1);
  expect(runsWaitingForALimit([run(waiting)], companies, backup)).toHaveLength(0);
  const bothOut = { accounts: on, limits: [...limits, noLimit('codex', '20m', '19:40')] };
  expect(runsWaitingForALimit([run(waiting)], bothOut, backup)).toHaveLength(0);
  expect(runsWaitingForALimit([run(waiting)], { accounts: on, limits: [noLimit('claude', '20m', '19:40')] }, noBackup)).toHaveLength(0);
});

it('gives steps that have not started the new default, and leaves the ones that did', () => {
  const steps = [
    step({ id: 'a', model: 'claude-opus', onDefault: true, state: 'running' }),
    step({ id: 'b', model: 'claude-opus', onDefault: true, state: 'pending' }),
    step({ id: 'c', model: 'claude-sonnet', state: 'pending' }),
  ];
  const [result] = withDefaultModels([run(running, { model: 'claude-opus', steps })], rulesWith(['gpt-sol']));
  expect(result?.steps.map((item) => [item.model, item.effort])).toEqual([
    ['claude-opus', 'max'],
    ['gpt-sol', 'xhigh'],
    ['claude-sonnet', 'max'],
  ]);
  expect(result?.model).toBe('claude-opus');
});

it('gives a run that has not started the new default in its head too', () => {
  const steps = [step({ model: 'claude-opus', onDefault: true, state: 'pending' })];
  const [result] = withDefaultModels([run({ state: 'queued' }, { model: 'claude-opus', steps })], rulesWith(['gpt-sol']));
  expect(result?.model).toBe('gpt-sol');
});

it('stops the work of a signed-out company, and only that', () => {
  const out = accounts('claude', { signedIn: false });
  expect(shown(run(running), out)).toEqual(['waiting_input', 'claude-sonnet', 'Claude is signed out. Continues after you sign in']);
  expect(shown(run(running, { model: 'gpt-sol' }), out)[0]).toBe('running');
  expect(shown(run(running, { origin: 'terminal' }), out)[0]).toBe('running');
  expect(shown(run({ state: 'completed' }), out)[0]).toBe('completed');
});

it('counts the agents of Nightdokk that work with a company, by the model of the step they are on', () => {
  const onCodex = run(running, { steps: [step({ model: 'gpt-sol', state: 'running' })] });
  const runs = [run(running), run(waiting), run(running, { archived: true }), onCodex];
  expect(agentsAtWork(runs, 'claude')).toBe(1);
  expect(agentsAtWork(runs, 'codex')).toBe(1);
});

it('names who works instead of a default that cannot work, and nobody while it waits or works', () => {
  const rules = rulesWith(['claude-opus', 'gpt-sol']);
  const lead = { block: 'lead' as const };
  expect(standInFor(lead, { accounts: off, limits: [] }, rules)).toEqual({ model: 'gpt-sol', insteadOf: 'claude-opus', why: 'off' });
  expect(standInFor(lead, { accounts: on, limits: [noLimit('claude', '9h', '06:00')] }, rules)?.why).toBe('limit');
  expect(standInFor(lead, { accounts: on, limits: [noLimit('claude', '10m', '19:40')] }, rules)).toBeNull();
  expect(standInFor(lead, { accounts: on, limits: [] }, rules)).toBeNull();
});

it('says nothing about a fallback when a step goes back to its own model', () => {
  const stopped = run(
    { state: 'paused_limit', resumeAt: '06:00' },
    { model: 'claude-sonnet', steps: [step({ model: 'claude-sonnet', fallbackFor: 'gpt-sol' })] },
  );
  const [moved] = withCompanyReasons([stopped], { accounts: off, limits: [] }, rulesWith(['gpt-sol']));
  expect(moved?.steps[0]?.model).toBe('gpt-sol');
  expect(moved?.steps[0]?.fallbackFor).toBeUndefined();
});
