import { describe, expect, it } from 'vitest';
import { canDeprecate, canPrefer, deprecate, offeredProfiles, prefer, restore, unprefer, validMarks } from './profileMarks';

const NAMES = ['steady', 'thrifty', 'twice-checked'];
const NONE = { preferred: null, deprecated: [] };

describe('profile marks', () => {
  it('offers every profile in saved order when none is marked, with no profile called default', () => {
    expect(offeredProfiles(NAMES, NONE)).toEqual(NAMES);
  });

  it('offers the preferred profile first', () => {
    const marks = prefer(NAMES, NONE, 'twice-checked');
    expect(offeredProfiles(NAMES, marks)).toEqual(['twice-checked', 'steady', 'thrifty']);
  });

  it('moves the preferred mark, so only one profile holds it', () => {
    expect(prefer(NAMES, prefer(NAMES, NONE, 'steady'), 'thrifty').preferred).toBe('thrifty');
  });

  it('does not offer a deprecated profile', () => {
    expect(offeredProfiles(NAMES, deprecate(NAMES, NONE, 'thrifty'))).toEqual(['steady', 'twice-checked']);
  });

  it('takes the preferred mark off a profile that is deprecated', () => {
    const marks = deprecate(NAMES, prefer(NAMES, NONE, 'steady'), 'steady');
    expect(marks).toEqual({ preferred: null, deprecated: ['steady'] });
    expect(offeredProfiles(NAMES, marks)[0]).toBe('thrifty');
  });

  it('refuses to prefer a deprecated profile until it is restored', () => {
    const marks = deprecate(NAMES, NONE, 'thrifty');
    expect(canPrefer(NAMES, marks, 'thrifty')).toBe(false);
    expect(() => prefer(NAMES, marks, 'thrifty')).toThrow('cannot be preferred');
    expect(prefer(NAMES, restore(marks, 'thrifty'), 'thrifty').preferred).toBe('thrifty');
  });

  it('refuses to deprecate the last profile that is still offered', () => {
    const marks = deprecate(NAMES, deprecate(NAMES, NONE, 'steady'), 'thrifty');
    expect(canDeprecate(NAMES, marks, 'twice-checked')).toBe(false);
    expect(() => deprecate(NAMES, marks, 'twice-checked')).toThrow('cannot be deprecated');
  });

  it('lets the preferred mark be taken off', () => {
    expect(unprefer(prefer(NAMES, NONE, 'steady'))).toEqual(NONE);
  });

  it('rejects stored marks that prefer a deprecated or unknown profile, or deprecate every profile', () => {
    expect(validMarks(NAMES, { preferred: 'steady', deprecated: ['steady'] })).toBe(false);
    expect(validMarks(NAMES, { preferred: 'gone', deprecated: [] })).toBe(false);
    expect(validMarks(NAMES, { preferred: null, deprecated: NAMES })).toBe(false);
    expect(validMarks(NAMES, { preferred: 'steady', deprecated: ['thrifty'] })).toBe(true);
  });
});
