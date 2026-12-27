import { expect, it } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { roleStarts } from './roleStarts';
import type { Run, RunStep, StageId } from './types';

const [seed] = INITIAL_RUNS;
if (!seed) throw new Error('No seed run');

const step = (stage: StageId, agent: string, attempts: number): RunStep => ({
  id: `${stage}-${agent}`,
  stage,
  agent,
  attempts,
  label: agent,
  model: 'claude-sonnet',
  modelVersion: null,
  effort: 'medium',
  state: 'done',
  minutes: 1,
  tokens: 1,
  costUsd: null,
});
const run = (state: 'completed' | 'failed' | 'running', steps: RunStep[]): Run => ({ ...seed, status: { state }, steps });

it('counts the runs a role worked in and every start, in the order of Work', () => {
  const runs = [
    run('completed', [step('implement', 'coder', 3), step('verify', 'verifier', 2)]),
    run('failed', [step('reproduce', 'tester', 1), step('implement', 'coder', 2)]),
  ];
  expect(roleStarts(runs)).toEqual([
    { role: 'reproduce', runs: 1, starts: 1 },
    { role: 'implement', runs: 2, starts: 5 },
    { role: 'refactor', runs: 0, starts: 0 },
  ]);
});

it('counts a run once for a role with two steps, and keeps two roles of the same agent apart', () => {
  const second = { ...step('implement', 'coder', 1), id: 'second' };
  expect(roleStarts([run('completed', [step('implement', 'coder', 1), second, step('refactor', 'coder', 1)])])).toEqual([
    { role: 'reproduce', runs: 0, starts: 0 },
    { role: 'implement', runs: 1, starts: 2 },
    { role: 'refactor', runs: 1, starts: 1 },
  ]);
});

it('leaves out runs that still work and steps that never started', () => {
  const runs = [run('running', [step('reproduce', 'tester', 1)]), run('completed', [step('refactor', 'coder', 0)])];
  expect(roleStarts(runs).map(({ runs: worked }) => worked)).toEqual([0, 0, 0]);
});
