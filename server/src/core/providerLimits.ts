import { millisecondsBetween, type Time } from './time.ts';
import type { LimitWindow } from './usage.ts';

const NUMBERS_LAST = 2 * 60 * 60 * 1000;

export function isUsedUp({ source, updated_at, remaining_pct }: LimitWindow, now: Time): boolean {
  const isOld = source === 'provider_telemetry' && millisecondsBetween(updated_at, now) > NUMBERS_LAST;
  return remaining_pct === 0 && !isOld;
}
