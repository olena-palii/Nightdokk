import fc from 'fast-check';
import { expect, it } from 'vitest';
import { IPAD } from '../../test/devices.ts';
import { deviceName } from './models.ts';

const IPAD_AS_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36';

it('a name is short and repeats nothing the device sent', () => {
  fc.assert(
    fc.property(fc.string({ unit: 'binary' }), (userAgent) => {
      const name = deviceName(`${userAgent}<script>`);
      expect(name.length).toBeGreaterThan(0);
      expect(name.length).toBeLessThanOrEqual(40);
      expect(name).not.toContain('<');
    }),
  );
});

it('known devices are named whatever surrounds the mark', () => {
  fc.assert(
    fc.property(fc.string({ unit: fc.constantFrom('x', 'y', 'z', ' ', ';', '(', ')') }), (noise) => {
      expect(deviceName(noise + IPAD)).toBe('iPad, Safari');
      expect(deviceName(noise + IPAD_AS_MAC)).toBe('iPad or Mac, Safari');
      expect(deviceName(noise + ANDROID)).toBe('Android device, Chrome');
      expect(deviceName(noise)).toBe('Unknown device');
    }),
  );
});

it.each([
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) CriOS/140.0 Mobile Safari/604.1', 'iPhone, Chrome'],
  ['Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36 Edg/140.0', 'Windows computer, Edge'],
  ['Mozilla/5.0 (X11; CrOS x86_64) Chrome/140.0 Safari/537.36 OPR/120.0', 'Chromebook, Opera'],
  ['Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0', 'Linux computer, Firefox'],
  ['Mozilla/5.0 (iPad) FxiOS/140.0 Safari/604.1', 'iPad, Firefox'],
  ['Mozilla/5.0 (Linux; Android 15) SamsungBrowser/28.0 Chrome/130.0 Safari/537.36', 'Android device, Samsung Internet'],
])('the browser %s is named %s', (userAgent, name) => {
  expect(deviceName(userAgent)).toBe(name);
});
