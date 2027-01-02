import { changeSession, type Recovery, type ResumeProblem, type Session } from '../core/session.ts';
import type { Time } from '../core/time.ts';

export interface Hold {
  readonly kind: 'hold';
  readonly resume_at: Time;
  readonly recovery: Recovery;
}

export interface Fail {
  readonly kind: 'fail';
  readonly message: string;
}

export const withProblem = (session: Session, problem: ResumeProblem): Session =>
  changeSession(session, { recovery: { ...session.recovery, problem } });
