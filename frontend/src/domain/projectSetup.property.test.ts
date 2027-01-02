import fc from 'fast-check';
import { describe, it } from 'vitest';
import { setupIn, startedLike, withSetup, type Decider, type ProjectSetup } from './projectSetup';

const decider = fc.constantFrom<Decider>('you', 'auto', 'agents');
const id = fc.constantFrom('a', 'b', 'c', 'constructor', '__new');
const setup: fc.Arbitrary<ProjectSetup> = fc.record({
  decides: decider,
  lead: fc.constant({ effort: 'medium' as const, skills: [] }),
  managers: fc.constant({ effort: 'medium' as const, skills: [], maxRuns: 3 }),
  helpers: fc.constant([]),
});
const setups = fc.dictionary(fc.constantFrom('a', 'b', 'c'), setup);

describe('project setup', () => {
  it('changes the setup of one project only', () => {
    fc.assert(
      fc.property(setups, id, id, fc.record({ standard: setup, decides: decider }), (all, target, other, { standard, decides }) => {
        const changed = withSetup(all, target, { decides }, standard);
        return (
          setupIn(changed, target, standard).decides === decides &&
          (other === target || setupIn(changed, other, standard) === setupIn(all, other, standard))
        );
      }),
    );
  });

  it('starts a new project like the chosen one, and later changes stay apart', () => {
    fc.assert(
      fc.property(setups, fc.option(id), fc.record({ standard: setup, decides: decider }), (all, from, { standard, decides }) => {
        const started = startedLike(all, 'new', from, standard);
        const before = from === null ? standard : setupIn(all, from, standard);
        const changed = withSetup(started, 'new', { decides }, standard);
        return setupIn(started, 'new', standard) === before && (from === null || setupIn(changed, from, standard) === before);
      }),
    );
  });
});
