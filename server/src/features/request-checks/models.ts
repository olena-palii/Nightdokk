import type { Judgement } from '../../core/pullRequests.ts';
import type { Time } from '../../core/time.ts';

export interface Published {
  readonly run: string;
  readonly node: string;
  readonly project: string;
  readonly number: number;
  readonly commit: string;
  readonly url: string;
  readonly base: string;
  readonly waiting_since: Time;
  readonly judgement: Judgement | null;
  readonly read_at: Time | null;
  readonly recheck: 'wanted' | 'reopening' | null;
  readonly was_rerun: boolean;
  readonly fixes_conflict: boolean;
}

export interface Judged {
  readonly judgement: Judgement;
  readonly since: Time;
  readonly at: Time;
}
