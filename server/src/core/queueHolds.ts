import { z } from 'zod';
import { create, model } from './model.ts';
import { isUsedUp } from './providerLimits.ts';
import type { Session } from './session.ts';
import { QueueHold } from './starts.ts';
import { later, type Time } from './time.ts';
import type { LimitWindow } from './usage.ts';

const RESET_MARGIN = 60 * 1000;

export const HeldReason = model({ kind: z.literal('held'), hold: QueueHold });

export const RunQueue = model({ holds: z.array(QueueHold).readonly() });
export type RunQueue = z.infer<typeof RunQueue>;

const limitEnds = ({ recovery }: Session): Time[] =>
  recovery.overloads > 0 ? [] : [recovery.limit_reset, recovery.next_limit_try].filter((end) => end !== null);

const waitsToContinue = (session: Session, now: Time): boolean =>
  limitEnds(session).length > 0 && session.paused_limit !== null && session.paused_limit.resume_at <= now;

export function limitHold(provider: string, windows: readonly LimitWindow[], sessions: readonly Session[], now: Time): QueueHold | null {
  const usedUp = windows
    .filter((window) => window.provider === provider && isUsedUp(window, now))
    .map(({ resets_at }) => resets_at)
    .filter((reset) => reset !== null);
  const limited = sessions.filter((session) => session.provider === provider);
  const until = [...usedUp, ...limited.flatMap(limitEnds)]
    .map((reset) => later(reset, RESET_MARGIN))
    .reduce((last, end) => (end > last ? end : last), now);
  if (until > now) {
    return create(QueueHold, { kind: 'usage_limit', provider, message: `The usage limit of ${provider} is reached`, until });
  }
  if (limited.some((session) => waitsToContinue(session, now))) {
    const message = `Runs paused for the usage limit of ${provider} continue first`;
    return create(QueueHold, { kind: 'usage_limit', provider, message });
  }
  return null;
}
