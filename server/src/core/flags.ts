import { InvalidValueError } from './errors.ts';

const TRUTHY: ReadonlySet<string> = new Set(['1', 'true', 'yes', 'on']);
const FALSY: ReadonlySet<string> = new Set(['0', 'false', 'no', 'off']);

export interface FeatureFlags {
  readonly audio_notifications: boolean;
}

export const DEFAULT_FLAGS: FeatureFlags = { audio_notifications: true };

export class InvalidFeatureFlagError extends InvalidValueError {
  override readonly name = 'InvalidFeatureFlagError';
}

function parseBool(name: string, raw: string): boolean {
  const normalized = raw.trim().toLowerCase();
  if (TRUTHY.has(normalized)) return true;
  if (FALSY.has(normalized)) return false;
  throw new InvalidFeatureFlagError(`Invalid boolean value for feature flag '${name}': '${raw}'`);
}

export function flagsFromEnv(env: Readonly<Partial<Record<string, string>>>, prefix = 'NIGHTDOKK_FF_'): FeatureFlags {
  const readFlag = (name: keyof FeatureFlags): boolean => {
    const key = `${prefix}${name.toUpperCase()}`;
    const raw = env[key];
    return raw === undefined ? DEFAULT_FLAGS[name] : parseBool(key, raw);
  };
  return { audio_notifications: readFlag('audio_notifications') };
}
