import fc from 'fast-check';
import { expect, it } from 'vitest';
import { devicesNoun, hasNewDevice, minutesSince } from './remoteAccess';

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

it('notices a device that was not there, and not one that left', () => {
  fc.assert(
    fc.property(fc.uniqueArray(fc.uuid()), fc.uuid(), (ids, added) => {
      expect(hasNewDevice(ids, ids.slice(1))).toBe(false);
      expect(hasNewDevice(ids, [added])).toBe(!ids.includes(added));
    }),
  );
});
