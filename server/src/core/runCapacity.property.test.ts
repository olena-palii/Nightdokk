import fc from 'fast-check';
import { expect, it } from 'vitest';
import { OrchestratorRunState } from './run.ts';
import { freePlaces, holdsPlace } from './runCapacity.ts';
import { SessionState } from './stateMachine.ts';

const steps = fc.option(fc.constantFrom(...SessionState.options));
const loadLists = fc.array(fc.tuple(fc.constantFrom(...OrchestratorRunState.options), steps));
const capacities = fc.integer({ min: 0, max: 50 });

it('free places are the capacity minus the runs that work', () => {
  fc.assert(
    fc.property(loadLists, capacities, (loads, capacity) => {
      expect(freePlaces(capacity, loads)).toBe(capacity - loads.filter(holdsPlace).length);
    }),
  );
});

it('runs that hold no place never change the free places', () => {
  fc.assert(
    fc.property(loadLists, loadLists, capacities, (loads, others, capacity) => {
      const idle = others.filter((load) => !holdsPlace(load));
      expect(freePlaces(capacity, [...loads, ...idle])).toBe(freePlaces(capacity, loads));
    }),
  );
});

it('only a running run whose step neither waits nor ended well holds a place', () => {
  const pairs = OrchestratorRunState.options.flatMap((run) => [null, ...SessionState.options].map((step) => [run, step] as const));
  for (const [run, step] of pairs) {
    const isIdle = step !== null && ['waiting_input', 'completed'].includes(step);
    expect(holdsPlace([run, step]), `${run} ${String(step)}`).toBe(run === 'running' && !isIdle);
  }
});
