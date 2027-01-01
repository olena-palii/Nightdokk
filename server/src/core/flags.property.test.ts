import fc from 'fast-check';
import { expect, it } from 'vitest';
import { DEFAULT_FLAGS, flagsFromEnv, InvalidFeatureFlagError } from './flags.ts';

const NAMES = Object.keys(DEFAULT_FLAGS);
const TRUE_WORDS = ['1', 'true', 'yes', 'on'];
const FALSE_WORDS = ['0', 'false', 'no', 'off'];
const anyText = fc.string({ unit: 'binary' });
const padding = fc.string({ unit: fc.constantFrom(' ', '\t', '\n'), maxLength: 3 });
const keyOf = (name: string): string => `NIGHTDOKK_FF_${name.toUpperCase()}`;

const spelled = (words: string[]) => fc.tuple(padding, fc.mixedCase(fc.constantFrom(...words)), padding).map((parts) => parts.join(''));

const chosenFlags = fc.dictionary(
  fc.constantFrom(...NAMES),
  fc.boolean().chain((value) => spelled(value ? TRUE_WORDS : FALSE_WORDS).map((raw) => ({ value, raw }))),
);

it('set flags are read and the rest keep defaults', () => {
  fc.assert(
    fc.property(chosenFlags, (chosen) => {
      const flags = Object.entries(chosen);
      const env = Object.fromEntries(flags.map(([name, { raw }]) => [keyOf(name), raw]));
      const expected = { ...DEFAULT_FLAGS, ...Object.fromEntries(flags.map(([name, { value }]) => [name, value])) };
      expect(flagsFromEnv(env)).toEqual(expected);
    }),
  );
});

it('any other value is rejected', () => {
  const others = anyText.filter((raw) => ![...TRUE_WORDS, ...FALSE_WORDS].includes(raw.trim().toLowerCase()));
  fc.assert(
    fc.property(fc.constantFrom(...NAMES), others, (name, raw) => {
      expect(() => flagsFromEnv({ [keyOf(name)]: raw })).toThrow(InvalidFeatureFlagError);
    }),
  );
});

it('unrelated variables change nothing', () => {
  const unrelated = anyText.filter((key) => !key.startsWith('NIGHTDOKK_FF_'));
  fc.assert(
    fc.property(fc.dictionary(unrelated, anyText), (env) => {
      expect(flagsFromEnv(env)).toEqual(DEFAULT_FLAGS);
    }),
  );
});
