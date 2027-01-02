import { describe, expect, it } from 'vitest';
import { anotherCompany, copyNameProblem, type LeadProfile } from './leadSetup';

const coding: LeadProfile = {
  name: 'Coding',
  approver: 'auto',
  rollbacks: 'auto',
  model: 'claude-opus',
  effort: 'medium',
  agent: 'project-lead',
  skills: [],
  helpers: [],
};

describe('lead profiles', () => {
  it('asks only when the new model is from another company', () => {
    expect(anotherCompany('claude-opus', 'claude-sonnet')).toBe(false);
    expect(anotherCompany('claude-opus', 'gpt-sol')).toBe(true);
    expect(anotherCompany('gpt-sol', 'gemini-neon')).toBe(true);
  });

  it('refuses an empty name and a name that another profile has, in any letter case', () => {
    expect(copyNameProblem('  ', [coding])).toBe('A profile needs a name.');
    expect(copyNameProblem(' coding ', [coding])).toBe('Another profile has this name.');
    expect(copyNameProblem('Web pages', [coding])).toBeNull();
  });
});
