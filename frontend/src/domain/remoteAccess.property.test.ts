import fc from 'fast-check';
import { expect, it } from 'vitest';
import { devicesNoun, formatCountdown, isNewDevice, minutesSince, secondsUntil } from './remoteAccess';

it('names one device in the singular and every other number in the plural', () => {
  fc.assert(
    fc.property(fc.nat(), (count) => {
      expect(devicesNoun(count)).toBe(count === 1 ? 'device' : 'devices');
    }),
  );
});

it('counts whole minutes and never a negative number, when the clocks differ', () => {
  const start = Date.parse('2026-01-01T00:00:00Z');
  fc.assert(
    fc.property(fc.integer({ min: -100_000, max: 100_000 }), fc.integer({ min: 0, max: 59_999 }), (minutes, rest) => {
      expect(minutesSince('2026-01-01T00:00:00Z', start + minutes * 60_000 + rest)).toBe(Math.max(0, minutes));
    }),
  );
});

it('calls a device new until exactly 24 hours after it connected', () => {
  const connected = Date.parse('2026-01-01T00:00:00Z');
  const day = 86_400_000;
  expect(isNewDevice('2026-01-01T00:00:00Z', connected + day - 1)).toBe(true);
  expect(isNewDevice('2026-01-01T00:00:00Z', connected + day)).toBe(false);
  fc.assert(
    fc.property(fc.integer({ min: -day, max: 3 * day }), (age) => {
      expect(isNewDevice('2026-01-01T00:00:00Z', connected + age)).toBe(age < day);
    }),
  );
});

it('counts down to zero exactly at the end, and stays there', () => {
  const end = Date.parse('2026-01-01T00:00:00Z');
  fc.assert(
    fc.property(fc.integer({ min: -600_000, max: 600_000 }), (left) => {
      const seconds = secondsUntil('2026-01-01T00:00:00Z', end - left);
      expect(seconds === 0).toBe(left <= 0);
      expect(seconds * 1000 - Math.max(0, left)).toBeGreaterThanOrEqual(0);
      expect(seconds * 1000 - Math.max(0, left)).toBeLessThan(1000);
    }),
  );
});

it('shows the time left as minutes and seconds that add up to it', () => {
  fc.assert(
    fc.property(fc.integer({ min: 0, max: 5999 }), (seconds) => {
      const shown = formatCountdown(seconds);
      expect(shown).toMatch(/^\d\d:[0-5]\d$/);
      expect(Number(shown.slice(0, 2)) * 60 + Number(shown.slice(3))).toBe(seconds);
    }),
  );
});
