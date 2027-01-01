import fc from 'fast-check';
import { expect, it } from 'vitest';
import { silenceText } from './connection';

it('says what to do at the computer only after two minutes, and always that the page continues by itself', () => {
  fc.assert(
    fc.property(fc.nat(), fc.nat({ max: 300_000 }), fc.boolean(), (since, silentMs, isUpdating) => {
      const text = silenceText(since, since + silentMs, isUpdating);
      expect(text).toMatch(/You do not have to refresh\..* continues by itself\.$/);
      expect(text.includes('run npm start')).toBe(silentMs >= 120_000);
      expect(text.startsWith('Nightdokk has not answered for more than 2 minutes.')).toBe(silentMs >= 120_000);
      expect(text.startsWith('Nightdokk is restarting.')).toBe(silentMs < 120_000 && isUpdating);
      expect(text.startsWith('Nightdokk is restarting or stopped.')).toBe(silentMs < 120_000 && !isUpdating);
    }),
  );
});
