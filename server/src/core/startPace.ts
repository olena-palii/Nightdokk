import { z } from 'zod';
import { model } from './model.ts';
import type { ProviderEvent } from './providers.ts';
import type { StartPace } from './starts.ts';
import { later, millisecondsBetween, Time } from './time.ts';

const OVERLOAD_PAUSE = 2 * 60 * 1000;
const WORKING_STARTS = 2;

export const OverloadedReason = model({ kind: z.literal('overloaded'), provider: z.string(), resume_at: Time });

export const USUAL_PACE: StartPace = { fewer: 0, lowered_at: 0, worked: 0, overloaded_at: null };

export function pauseEnds({ overloaded_at }: StartPace, now: Time): Time | null {
  if (overloaded_at === null) return null;
  const passed = millisecondsBetween(overloaded_at, now);
  return passed >= 0 && passed < OVERLOAD_PAUSE ? later(overloaded_at, OVERLOAD_PAUSE) : null;
}

const isPausing = (pace: StartPace, now: Time): boolean => pauseEnds(pace, now) !== null;

export const isUsual = (pace: StartPace, now: Time): boolean => pace.fewer === 0 && !isPausing(pace, now);

export function hasRoom(pace: StartPace, starting: number, now: Time, capacity: number): boolean {
  if (isUsual(pace, now)) return true;
  return !isPausing(pace, now) && starting < Math.max(1, capacity - pace.fewer);
}

export interface Overload {
  readonly agent: number;
  readonly newest: number;
  readonly now: Time;
  readonly capacity: number;
}

export function afterOverload(pace: StartPace, { agent, newest, now, capacity }: Overload): StartPace {
  if (agent <= pace.lowered_at) return { ...pace, overloaded_at: now };
  return { fewer: Math.min(pace.fewer + 1, capacity - 1), lowered_at: newest, worked: 0, overloaded_at: now };
}

export function afterWorkingStart(pace: StartPace, agent: number): StartPace {
  if (pace.fewer === 0 || agent <= pace.lowered_at) return pace;
  if (pace.worked + 1 < WORKING_STARTS) return { ...pace, worked: pace.worked + 1 };
  return { ...pace, fewer: pace.fewer - 1, worked: 0 };
}

export const showsOverload = (events: readonly ProviderEvent[]): boolean =>
  events.some((event) => event.kind === 'rate_limit' && event.overloaded);

export const showsWork = (events: readonly ProviderEvent[]): boolean =>
  events.some(({ kind }) => kind === 'tool_call' || kind === 'waiting_input' || kind === 'completed');
