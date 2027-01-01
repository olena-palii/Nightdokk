import fc from 'fast-check';
import { expect, it } from 'vitest';
import { NOW } from '../test/samples.ts';
import type { ProviderEvent } from './providers.ts';
import { afterOverload, afterWorkingStart, hasRoom, isUsual, pauseEnds, showsOverload, showsWork, USUAL_PACE } from './startPace.ts';
import type { StartPace } from './starts.ts';
import { later } from './time.ts';

const MINUTE = 60_000;
const LATER = later(NOW, 2 * MINUTE);
const agents = fc.integer({ min: 1, max: 30 });
const stepLists = fc.array(fc.tuple(fc.constantFrom('overload', 'works'), agents), { maxLength: 30 });

const overloaded = (pace: StartPace, agent: number, newest: number): StartPace =>
  afterOverload(pace, { agent, newest, now: NOW, capacity: 3 });

function after(steps: (readonly [string, number])[]): StartPace {
  let pace = USUAL_PACE;
  let newest = 30;
  for (const [kind, agent] of steps) {
    if (kind === 'overload') {
      pace = overloaded(pace, agent, newest);
      newest += 1;
    } else pace = afterWorkingStart(pace, agent);
  }
  return pace;
}

it('one agent may always start when the pause is over', () => {
  fc.assert(fc.property(stepLists, (steps) => hasRoom(after(steps), 0, LATER, 3)));
});

it('four starts that work bring every place back', () => {
  fc.assert(
    fc.property(stepLists, (steps) => {
      const pace = [100, 101, 102, 103].reduce(afterWorkingStart, after(steps));
      expect(isUsual(pace, LATER)).toBe(true);
    }),
  );
});

it('nothing starts during the pause', () => {
  fc.assert(
    fc.property(stepLists, agents, (steps, agent) => {
      const pace = overloaded(after(steps), agent, 100);
      expect(pauseEnds(pace, NOW)).toBe(LATER);
      expect(pauseEnds(pace, LATER)).toBeNull();
      expect(hasRoom(pace, 0, later(LATER, -1000), 3)).toBe(false);
      expect(hasRoom(pace, 2, LATER, 3)).toBe(false);
    }),
  );
});

it('agents that started before the overload take one place together', () => {
  fc.assert(
    fc.property(fc.array(agents, { minLength: 1 }), (started) => {
      const pace = started.reduce((known, agent) => overloaded(known, agent, 30), USUAL_PACE);
      expect(hasRoom(pace, 1, LATER, 3)).toBe(true);
    }),
  );
});

it('a clock that went back does not make the pause longer', () => {
  fc.assert(
    fc.property(stepLists, fc.integer({ min: 1, max: 3000 }), (steps, minutes) => {
      const pace = after([...steps, ['overload', 1]]);
      expect(hasRoom(pace, 0, later(NOW, -minutes * MINUTE), 3)).toBe(true);
    }),
  );
});

it('an overload leaves one place fewer of those the node has', () => {
  fc.assert(
    fc.property(fc.integer({ min: 2, max: 50 }), fc.nat({ max: 60 }), (capacity, starting) => {
      const pace = afterOverload(USUAL_PACE, { agent: 1, newest: 1, now: NOW, capacity });
      expect(hasRoom(pace, starting, LATER, capacity)).toBe(starting < capacity - 1);
    }),
  );
});

it('only an overload shows one and only a step of the agent shows work', () => {
  const limit = (isOverload: boolean): ProviderEvent => ({ kind: 'rate_limit', resets_at: null, window: null, overloaded: isOverload });
  const work: ProviderEvent[] = [
    { kind: 'tool_call', name: 'Read', running: true },
    { kind: 'waiting_input', prompt: 'Which?' },
    { kind: 'completed' },
  ];
  const silent: ProviderEvent[] = [limit(false), { kind: 'error', message: 'broken' }, { kind: 'session_id', session_id: 'id' }];
  fc.assert(
    fc.property(fc.array(fc.constantFrom(...silent)), fc.constantFrom(...work), fc.boolean(), (others, step, isOverload) => {
      expect([showsOverload(others), showsWork(others)]).toEqual([false, false]);
      const events = [...others, isOverload ? limit(true) : step, ...others];
      expect([showsOverload(events), showsWork(events)]).toEqual([isOverload, !isOverload]);
    }),
  );
});
