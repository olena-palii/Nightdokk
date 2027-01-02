import { describe, expect, it } from 'vitest';
import {
  canDeprecate,
  deprecate,
  forgetProjects,
  offeredProfiles,
  removeProjectDefault,
  restore,
  setDefault,
  setProjectDefault,
  toggleProject,
  validMarks,
  type ProfileMarks,
} from './profileMarks';

const NAMES = ['steady', 'thrifty', 'game'];
const MARKS: ProfileMarks = { default: 'thrifty', projectDefaults: {}, projects: {}, deprecated: [] };

const forGames = () => toggleProject(NAMES, MARKS, 'game', 'miner');

describe('profile marks', () => {
  it('offers the default of the project first and the rest in saved order', () => {
    expect(offeredProfiles(NAMES, MARKS, 'miner')).toEqual(['thrifty', 'steady', 'game']);
    const marks = setProjectDefault(NAMES, MARKS, 'miner', 'game');
    expect(offeredProfiles(NAMES, marks, 'miner')).toEqual(['game', 'steady', 'thrifty']);
    expect(offeredProfiles(NAMES, marks, 'farm')).toEqual(['thrifty', 'steady', 'game']);
  });

  it('starts a project with the general default again once its own is taken away', () => {
    const marks = removeProjectDefault(setProjectDefault(NAMES, MARKS, 'miner', 'game'), 'miner');
    expect(offeredProfiles(NAMES, marks, 'miner')[0]).toBe('thrifty');
  });

  it('offers a limited profile only to its projects', () => {
    expect(offeredProfiles(NAMES, forGames(), 'miner')).toContain('game');
    expect(offeredProfiles(NAMES, forGames(), 'farm')).not.toContain('game');
  });

  it('is for all projects again when the last project is taken away', () => {
    expect(toggleProject(NAMES, forGames(), 'game', 'miner').projects).toEqual({});
  });

  it('removes the default of a project that is taken out of the profile', () => {
    const limited = toggleProject(NAMES, forGames(), 'game', 'farm');
    const marks = toggleProject(NAMES, setProjectDefault(NAMES, limited, 'miner', 'game'), 'game', 'miner');
    expect(marks.projects).toEqual({ game: ['farm'] });
    expect(marks.projectDefaults).toEqual({});
  });

  it('keeps the general default open to every project', () => {
    expect(() => toggleProject(NAMES, MARKS, 'thrifty', 'miner')).toThrow('for all projects');
    expect(() => setDefault(NAMES, forGames(), 'game')).toThrow('cannot become the general default');
  });

  it('refuses a default for a project that cannot use the profile', () => {
    expect(() => setProjectDefault(NAMES, forGames(), 'farm', 'game')).toThrow('cannot become the default');
  });

  it('does not offer a deprecated profile until it is restored', () => {
    const marks = deprecate(NAMES, MARKS, 'steady');
    expect(offeredProfiles(NAMES, marks, 'miner')).toEqual(['thrifty', 'game']);
    expect(offeredProfiles(NAMES, restore(marks, 'steady'), 'miner')).toEqual(['thrifty', 'steady', 'game']);
  });

  it('deprecates no profile that the general default or a project starts with', () => {
    expect(canDeprecate(NAMES, MARKS, 'thrifty')).toBe(false);
    expect(() => deprecate(NAMES, setProjectDefault(NAMES, MARKS, 'miner', 'game'), 'game')).toThrow('cannot be deprecated');
    expect(deprecate(NAMES, setDefault(NAMES, MARKS, 'steady'), 'thrifty').deprecated).toEqual(['thrifty']);
  });

  it('forgets a project that is gone, and offers its profile to no other project', () => {
    const marks = forgetProjects(setProjectDefault(NAMES, forGames(), 'miner', 'game'), ['farm']);
    expect(marks.projectDefaults).toEqual({});
    expect(offeredProfiles(NAMES, marks, 'farm')).not.toContain('game');
  });

  it('treats a name that every object has as any other name', () => {
    const names = [...NAMES, 'constructor'];
    expect(offeredProfiles(names, MARKS, 'toString')).toEqual(['thrifty', 'steady', 'game', 'constructor']);
    expect(canDeprecate(names, MARKS, 'constructor')).toBe(true);
  });

  it('rejects stored marks that break a rule', () => {
    expect(validMarks(NAMES, MARKS)).toBe(true);
    expect(validMarks(NAMES, { ...MARKS, default: 'gone' })).toBe(false);
    expect(validMarks(NAMES, { ...MARKS, deprecated: ['thrifty'] })).toBe(false);
    expect(validMarks(NAMES, { ...MARKS, deprecated: ['gone'] })).toBe(false);
    expect(validMarks(NAMES, { ...MARKS, projects: { thrifty: ['miner'] } })).toBe(false);
    expect(validMarks(NAMES, { ...MARKS, projects: { game: ['farm'] }, projectDefaults: { miner: 'game' } })).toBe(false);
  });
});
