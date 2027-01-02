import fc from 'fast-check';
import { describe, it } from 'vitest';
import { copyNameProblem, patchByName, type LeadProfile } from './leadSetup';

const effort = fc.constantFrom('low' as const, 'high' as const);
const name = fc.constantFrom('Coding', 'Game development', 'coding', ' Coding ', '', '  ', 'Web pages');
const profile: fc.Arbitrary<LeadProfile> = fc.record({
  name,
  approver: fc.constant('auto' as const),
  rollbacks: fc.constant('auto' as const),
  effort,
  agent: fc.constant('project-lead'),
  skills: fc.constant([]),
  helpers: fc.constant([]),
});

describe('lead setup', () => {
  it('accepts a name for a copy exactly when it is not empty and no profile has it in any letter case', () => {
    fc.assert(
      fc.property(name, fc.array(profile), (wanted, profiles) => {
        const key = wanted.trim().toLowerCase();
        const free = key !== '' && !profiles.some((item) => item.name.toLowerCase() === key);
        return (copyNameProblem(wanted, profiles) === null) === free;
      }),
    );
  });

  it('changes only the profiles with the given name, and keeps their order', () => {
    fc.assert(
      fc.property(fc.array(profile), name, effort, (profiles, target, next) => {
        const changed = patchByName<LeadProfile>(profiles, target, { effort: next });
        return (
          changed.length === profiles.length &&
          profiles.every((item, index) => (item.name === target ? changed[index]?.effort === next : changed[index] === item))
        );
      }),
    );
  });
});
