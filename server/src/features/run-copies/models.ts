import type { Time } from '../../core/time.ts';

export interface RunStart {
  readonly run: string;
  readonly node: string;
  readonly project: string;
  readonly base: string;
  readonly fetched_at: Time | null;
}
