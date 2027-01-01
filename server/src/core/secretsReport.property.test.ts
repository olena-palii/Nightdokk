import fc from 'fast-check';
import { expect, it } from 'vitest';
import { secretsReport } from './secretsReport.ts';

const secrets = fc.record({ rule: fc.constantFrom('token', 'key'), where: fc.constantFrom('a:1', 'b:2', 'c') });

it('a report names each secret once in order up to the limit', () => {
  fc.assert(
    fc.property(fc.array(secrets, { minLength: 1, maxLength: 12 }), fc.integer({ min: 1, max: 8 }), (found, limit) => {
      const [named = '', advice] = secretsReport(found, limit).split('\n\n');
      const lines = found.map(({ rule, where }) => `A secret (${rule}) in ${where}`);
      const places = lines.filter((line, index) => lines.indexOf(line) === index);
      expect(named.split('\n')).toEqual(places.slice(0, limit));
      expect(advice).toMatch(/^Take each secret out of the commit .* does not count here\.$/);
    }),
  );
});

it('two secrets that read the same are both named and both count', () => {
  const found = [
    { rule: 'z) in q', where: 'w' },
    { rule: 'z', where: 'q) in w' },
  ];
  const named = (limit: number) => secretsReport(found, limit).split('\n\n')[0];
  expect(named(2)).toBe('A secret (z) in q) in w\nA secret (z) in q) in w');
  expect(named(1)).toBe('A secret (z) in q) in w');
});
