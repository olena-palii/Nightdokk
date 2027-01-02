import type { Time } from '../../core/time.ts';

export interface Approval {
  readonly run: string;
  readonly node: string;
  readonly commit: string;
  readonly number: number;
  readonly url: string;
  readonly waiting_since: Time;
  readonly without_checks: boolean;
}
