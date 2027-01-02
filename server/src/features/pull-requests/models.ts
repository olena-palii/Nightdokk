import type { Judgement, PullRequestState } from '../../core/pullRequests.ts';

export interface Publication {
  readonly run: string;
  readonly node: string;
  readonly project: string;
  readonly branch: string;
  readonly commit: string;
  readonly base: string;
  readonly cancelled: boolean;
  readonly url: string | null;
}

export interface SavedRequest {
  readonly base: string;
  readonly state: PullRequestState | null;
  readonly wanted: string | null;
  readonly judgement: Judgement | null;
  readonly may_fix_conflict: boolean;
  readonly is_merging: boolean;
}
