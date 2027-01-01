import { z } from 'zod';
import { ExpectedError } from './errors.ts';
import { model } from './model.ts';
import { CommitSha } from './project.ts';
import { Time } from './time.ts';

const Count = z.int().min(0);

export const RemoteProblem = z.enum([
  'unreachable',
  'signed_out',
  'no_right',
  'refused',
  'branch_moved',
  'no_github',
  'local_git',
  'elsewhere',
]);
export type RemoteProblem = z.infer<typeof RemoteProblem>;

export class RemoteError extends ExpectedError {
  override readonly name = 'RemoteError';
  readonly problem: RemoteProblem;
  constructor(problem: RemoteProblem, message: string, options?: ErrorOptions) {
    super(message, options);
    this.problem = problem;
  }
}

export const PullRequestState = z.enum(['open', 'closed', 'merged']);
export type PullRequestState = z.infer<typeof PullRequestState>;

export type CheckOutcome = 'passed' | 'failed' | 'broken' | 'pending';

export interface CheckResult {
  readonly name: string;
  readonly outcome: CheckOutcome;
  readonly url: string | null;
  readonly may_be_required: boolean;
}

export interface PullRequestReading {
  readonly state: PullRequestState;
  readonly head: string;
  readonly has_conflict: boolean | null;
  readonly checks: readonly CheckResult[];
  readonly all_listed: boolean;
  readonly required: readonly string[];
  readonly title: string;
  readonly merged_as: string | null;
}

export const Verdict = z.enum([
  'closed',
  'merged',
  'other_head',
  'conflict',
  'failed',
  'broken',
  'no_checks',
  'silent',
  'waiting',
  'passed',
]);
export type Verdict = z.infer<typeof Verdict>;

export const Judgement = model({
  verdict: Verdict,
  checks: z.array(z.string()).readonly().default([]),
  passed: Count.default(0),
  total: Count.default(0),
  conflict: z.boolean().default(false),
});
export type Judgement = z.infer<typeof Judgement>;

export const RequestQuestion = z.enum([
  'broken',
  'no_checks',
  'silent',
  'other_head',
  'signed_out',
  'no_right',
  'refused',
  'branch_moved',
  'no_github',
  'elsewhere',
]);
export type RequestQuestion = z.infer<typeof RequestQuestion>;

export const RequestMerge = model({
  state: z.enum(['wanted', 'sending', 'refused', 'merged']),
  message: z.string().nullable().default(null),
});
export type RequestMerge = z.infer<typeof RequestMerge>;

export const RunPullRequest = model({
  commit: CommitSha.nullable().default(null),
  number: z.int().nullable().default(null),
  url: z.string().nullable().default(null),
  state: PullRequestState.nullable().default(null),
  judgement: Judgement.nullable().default(null),
  read_at: Time.nullable().default(null),
  problem: RemoteProblem.nullable().default(null),
  message: z.string().nullable().default(null),
  question: RequestQuestion.nullable().default(null),
  merge: RequestMerge.nullable().default(null),
});
export type RunPullRequest = z.infer<typeof RunPullRequest>;

export interface PullRequestFacts {
  readonly state: PullRequestState | null;
  readonly wanted: string | null;
  readonly has_work: boolean;
  readonly has_conflict: boolean;
  readonly may_fix_conflict: boolean;
  readonly has_comments: boolean;
  readonly is_merging: boolean;
}

export interface GitHubRepository {
  readonly owner: string;
  readonly name: string;
}

export interface PullRequest {
  readonly number: number;
  readonly url: string;
  readonly state: PullRequestState;
}

export interface NewPullRequest {
  readonly branch: string;
  readonly base: string;
  readonly title: string;
  readonly body: string;
}

export interface Said {
  readonly id: string;
  readonly author: string;
  readonly body: string;
  readonly at: Time;
  readonly may_change: boolean;
  readonly by_this_account: boolean;
  readonly is_draft: boolean;
}

export interface Conversation {
  readonly url: string;
  readonly said: readonly Said[];
  readonly thread: string | null;
  readonly resolved: boolean;
  readonly place: string | null;
}

export interface NewAnswer {
  readonly comment: string;
  readonly thread: string | null;
  readonly url: string;
  readonly text: string | null;
}
