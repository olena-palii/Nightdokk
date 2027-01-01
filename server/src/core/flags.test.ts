import { expect, it } from 'vitest';
import { flagsFromEnv, InvalidFeatureFlagError } from './flags.ts';

it('defaults match mvp contract', () => {
  expect(flagsFromEnv({})).toEqual({ audio_notifications: true });
});

it('env overrides are parsed', () => {
  expect(flagsFromEnv({ NIGHTDOKK_FF_AUDIO_NOTIFICATIONS: 'off' }).audio_notifications).toBe(false);
});

it('invalid flag value fails fast', () => {
  const read = () => flagsFromEnv({ NIGHTDOKK_FF_AUDIO_NOTIFICATIONS: 'maybe' });
  expect(read).toThrow(InvalidFeatureFlagError);
  expect(read).toThrow("Invalid boolean value for feature flag 'NIGHTDOKK_FF_AUDIO_NOTIFICATIONS': 'maybe'");
});
