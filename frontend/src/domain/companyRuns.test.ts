import { expect, it } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import type { CompanyAccount } from './companies';
import { agentsAtWork, withCompanyReasons } from './companyRuns';
import type { ProviderId, ProviderLimit, Run, RunStatus } from './types';

const accounts = (changed: ProviderId, change: Partial<CompanyAccount>): CompanyAccount[] =>
  (['claude', 'codex', 'antigravity'] as const).map((provider) => ({
    provider,
    plan: 'Max',
    on: true,
    signedIn: true,
    ...(provider === changed ? change : {}),
  }));

function run(status: RunStatus, change: Partial<Run> = {}): Run {
  const seed = INITIAL_RUNS.find(({ id }) => id === 'run-127');
  if (!seed) throw new Error('Missing run run-127');
  return { ...seed, status, model: 'claude-sonnet', steps: [], now: 'Before', ...change };
}

const waiting: RunStatus = { state: 'paused_limit', resumeAt: '14:45' };
const running: RunStatus = { state: 'running' };

const shown = (one: Run, known: CompanyAccount[], fallback?: 'gpt-sol', limits: ProviderLimit[] = []) => {
  const [result] = withCompanyReasons([one], { accounts: known, limits }, () => fallback);
  return [result?.status.state, result?.now];
};

it('lets an agent that works finish when its company is switched off', () => {
  expect(shown(run(running), accounts('claude', { on: false }), 'gpt-sol')).toEqual(['running', 'Before']);
});

it('gives waiting work of a company that is off to the fallback of the agent, or lets it wait', () => {
  const off = accounts('claude', { on: false });
  expect(shown(run(waiting), off, 'gpt-sol')).toEqual(['running', 'Claude is off, so GPT Sol goes on with the step']);
  expect(shown(run(waiting), off)).toEqual(['paused_limit', 'Claude is off. Waits until you switch it on']);
});

it('does not give work to a fallback that is off or signed out', () => {
  const both = accounts('claude', { on: false }).map((item) => (item.provider === 'codex' ? { ...item, signedIn: false } : item));
  expect(shown(run(waiting), both, 'gpt-sol')).toEqual(['paused_limit', 'Claude is off. Waits until you switch it on']);
});

it('lets waiting work wait for a fallback that has no limit left', () => {
  const full: ProviderLimit = { provider: 'codex', windows: null, reachedResetsIn: '24m', reachedUntil: '19:40' };
  expect(shown(run(waiting), accounts('claude', { on: false }), 'gpt-sol', [full])).toEqual([
    'paused_limit',
    'Claude is off. GPT Sol goes on at 19:40',
  ]);
});

it('counts an agent for the company that took its step over', () => {
  const step = { id: 's', label: 'Step', effort: 'medium', agent: 'coder', attempts: 1, minutes: 1, tokens: 1, costUsd: null } as const;
  const one = run(waiting, { steps: [{ ...step, stage: 'work', model: 'claude-sonnet', modelVersion: null, state: 'waiting' }] });
  const taken = withCompanyReasons([one], { accounts: accounts('claude', { on: false }), limits: [] }, () => 'gpt-sol');
  expect(agentsAtWork(taken, 'codex')).toBe(1);
});

it('stops the work of a signed-out company, and only that', () => {
  const out = accounts('claude', { signedIn: false });
  expect(shown(run(running), out)).toEqual(['waiting_input', 'Claude is signed out. Continues after you sign in']);
  expect(shown(run(running, { model: 'gpt-sol' }), out)).toEqual(['running', 'Before']);
  expect(shown(run(running, { origin: 'terminal' }), out)).toEqual(['running', 'Before']);
  expect(shown(run({ state: 'completed' }), out)).toEqual(['completed', 'Before']);
});

it('counts the agents of Nightdokk that work with a company, by the model of the step they are on', () => {
  const step = { id: 's', label: 'Step', effort: 'medium', agent: 'coder', attempts: 1, minutes: 1, tokens: 1, costUsd: null } as const;
  const onCodex = run(running, { steps: [{ ...step, stage: 'work', model: 'gpt-sol', modelVersion: null, state: 'running' }] });
  const runs = [run(running), run(waiting), run(running, { archived: true }), onCodex];
  expect(agentsAtWork(runs, 'claude')).toBe(1);
  expect(agentsAtWork(runs, 'codex')).toBe(1);
});
