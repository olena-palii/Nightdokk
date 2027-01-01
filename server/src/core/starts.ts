import { z } from 'zod';
import { model } from './model.ts';
import { Time } from './time.ts';

export const QueueHold = model({
  kind: z.enum(['disk_full', 'disk_unchecked', 'image_missing', 'image_unchecked', 'usage_limit', 'signed_out', 'github', 'overloaded']),
  provider: z.string().nullable().default(null),
  message: z.string(),
  until: Time.nullable().default(null),
});
export type QueueHold = z.infer<typeof QueueHold>;

export interface SignIn {
  readonly provider: string;
  readonly shown_by: number;
  readonly works: boolean | null;
  readonly signed_in_at: number;
}

export type StartAnswer = 'may_start' | 'needs_sign_in' | 'after_the_try' | 'after_an_overload';

export interface StartPace {
  readonly fewer: number;
  readonly lowered_at: number;
  readonly worked: number;
  readonly overloaded_at: Time | null;
}

export interface SignInRepositoryPort {
  getSignIn(provider: string): SignIn;
  noteStart(sessionId: string, provider: string): void;
  noteShown(sessionId: string, provider: string, works: boolean): void;
  noteOverload(sessionId: string, provider: string, now: Time): void;
  noteWork(sessionId: string, provider: string): void;
  noteMark(provider: string, mark: string): void;
  noteSignIn(provider: string): void;
  answerStart(provider: string, sessionId: string | null, now: Time): StartAnswer;
  getPace(provider: string): StartPace;
  noteHeldStart(sessionId: string, provider: string, now: Time): StartAnswer;
}
