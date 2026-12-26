import { describe, expect, it } from 'vitest';
import { deprecate, hasNoMark, offeredProfiles, restore, setDefault, validMarks } from './profileMarks';

const NAMES = ['steady', 'thrifty', 'twice-checked'];
const MARKS = { default: 'thrifty', deprecated: [] };

describe('profile marks', () => {
  it('offers the default profile first and the rest in saved order', () => {
    expect(offeredProfiles(NAMES, MARKS)).toEqual(['thrifty', 'steady', 'twice-checked']);
  });

  it('moves the default, so exactly one profile is the default', () => {
    expect(setDefault(NAMES, MARKS, 'steady')).toEqual({ default: 'steady', deprecated: [] });
  });

  it('does not offer a deprecated profile until it is restored', () => {
    const marks = deprecate(NAMES, MARKS, 'steady');
    expect(offeredProfiles(NAMES, marks)).toEqual(['thrifty', 'twice-checked']);
    expect(offeredProfiles(NAMES, restore(marks, 'steady'))).toEqual(['thrifty', 'steady', 'twice-checked']);
  });

  it('deprecates the old default only after another profile became the default', () => {
    expect(hasNoMark(NAMES, MARKS, 'thrifty')).toBe(false);
    expect(() => deprecate(NAMES, MARKS, 'thrifty')).toThrow('cannot be deprecated');
    expect(deprecate(NAMES, setDefault(NAMES, MARKS, 'steady'), 'thrifty')).toEqual({ default: 'steady', deprecated: ['thrifty'] });
  });

  it('refuses to make a deprecated profile the default', () => {
    expect(() => setDefault(NAMES, deprecate(NAMES, MARKS, 'steady'), 'steady')).toThrow('cannot become the default');
  });

  it('rejects stored marks with an unknown or deprecated default', () => {
    expect(validMarks(NAMES, { default: 'steady', deprecated: ['steady'] })).toBe(false);
    expect(validMarks(NAMES, { default: 'gone', deprecated: [] })).toBe(false);
    expect(validMarks(NAMES, { default: 'steady', deprecated: ['gone'] })).toBe(false);
    expect(validMarks(NAMES, { default: 'steady', deprecated: ['thrifty'] })).toBe(true);
  });
});
