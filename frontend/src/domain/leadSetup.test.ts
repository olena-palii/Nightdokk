import { describe, expect, it } from 'vitest';
import { copyNameProblem, type LeadProfile } from './leadSetup';

const coding: LeadProfile = {
  name: 'Coding',
  approver: 'auto',
  rollbacks: 'auto',
  effort: 'medium',
  agent: 'project-lead',
  skills: [],
  helpers: [],
};

describe('lead profiles', () => {
  it('refuses an empty name and a name that another profile has, in any letter case', () => {
    expect(copyNameProblem('  ', [coding])).toBe('A profile needs a name.');
    expect(copyNameProblem(' coding ', [coding])).toBe('Another profile has this name.');
    expect(copyNameProblem('Web pages', [coding])).toBeNull();
  });
});
