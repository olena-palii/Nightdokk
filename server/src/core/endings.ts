import { z } from 'zod';
import { model } from './model.ts';
import { PausedLimitInfo, StopKind } from './session.ts';
import type { Time } from './time.ts';

export type Closing = 'cancel' | 'archive';

export const Ending = model({
  state: z.enum(['waiting_input', 'paused_limit', 'completed', 'failed']),
  error: z.string().nullable().default(null),
  stop: StopKind.nullable().default(null),
  paused: PausedLimitInfo.nullable().default(null),
  question_id: z.int().nullable().default(null),
});
export type Ending = z.infer<typeof Ending>;

export function kindOf({ state }: Ending): 'end' | 'failure' | 'pause' {
  if (state === 'failed') return 'failure';
  return state === 'paused_limit' ? 'pause' : 'end';
}

export interface ActionRepositoryPort {
  saveClosing(sessionId: string, kind: Closing, at: Time): void;
  saveEnding(sessionId: string, containerId: string, ending: Ending, at: Time): void;
  waitingEnding(sessionId: string): Ending;
  carriedOut(sessionId: string, at: Time): void;
  waitingSessions(): string[];
}
