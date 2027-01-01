import { expect, it } from 'vitest';
import { ALLOWED_TRANSITIONS, SessionState, WORKING_STATES } from './stateMachine.ts';

it('every state has transition entry', () => {
  expect(Object.keys(ALLOWED_TRANSITIONS).toSorted()).toEqual(SessionState.options.toSorted());
  expect([...WORKING_STATES]).toEqual(['queued', 'provisioning', 'running']);
});

it('only finished work can go on after its end', () => {
  const { completed, failed, cancelled } = ALLOWED_TRANSITIONS;
  expect({ completed, failed, cancelled }).toEqual({ completed: ['running'], failed: [], cancelled: [] });
});
