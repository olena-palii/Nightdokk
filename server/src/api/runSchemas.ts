import { z } from '@hono/zod-openapi';
import { OpenApproval } from '../core/approvals.ts';
import { Id } from '../core/ids.ts';
import {
  Judgement,
  PullRequestState,
  RemoteProblem,
  RequestMerge,
  RequestQuestion,
  RunPullRequest,
  Verdict,
} from '../core/pullRequests.ts';
import { HeldReason, RunQueue } from '../core/queueHolds.ts';
import {
  BranchFetchFailedReason,
  CancellingReason,
  LaunchFailedReason,
  NoConnectionReason,
  NodeUnavailableReason,
  ProfileUnreadableReason,
  RetriesExhaustedReason,
  RetryingReason,
  RoundsExhaustedReason,
  SessionFailedReason,
  StepFailedReason,
  UsageLimitReason,
} from '../core/run.ts';
import { SessionRun, WorkflowRun } from '../core/runs.ts';
import { RunStage } from '../core/runStages.ts';
import { SignedOutReason } from '../core/signIns.ts';
import { OverloadedReason } from '../core/startPace.ts';
import { QueueHold } from '../core/starts.ts';
import { TokenCountsAnswer } from './answers.ts';
import { named } from './describe.ts';
import './sessionSchemas.ts';

named('BranchFetchFailedReason', BranchFetchFailedReason);
named('CancellingReason', CancellingReason);
named('HeldReason', HeldReason);
named('LaunchFailedReason', LaunchFailedReason);
named('NoConnectionReason', NoConnectionReason);
named('NodeUnavailableReason', NodeUnavailableReason);
named('OverloadedReason', OverloadedReason);
named('ProfileUnreadableReason', ProfileUnreadableReason);
named('RetriesExhaustedReason', RetriesExhaustedReason);
named('RetryingReason', RetryingReason);
named('RoundsExhaustedReason', RoundsExhaustedReason);
named('SessionFailedReason', SessionFailedReason);
named('SignedOutReason', SignedOutReason);
named('StepFailedReason', StepFailedReason);
named('UsageLimitReason', UsageLimitReason);

named('Judgement', Judgement);
named('OpenApproval', OpenApproval);
named('PullRequestState', PullRequestState);
named('QueueHold', QueueHold);
named('RemoteProblem', RemoteProblem);
named('RequestMerge', RequestMerge);
named('RequestQuestion', RequestQuestion);
named('RunPullRequest', RunPullRequest);
named('RunStage', RunStage);
named('Verdict', Verdict);

export const QueueAnswer = named('RunQueue', RunQueue);

const OpenQuestion = named('OpenQuestion', z.strictObject({ session_id: Id, id: z.int().min(1), prompt: z.string() }));
const StepEffort = named(
  'StepEffort',
  z.strictObject({ session_id: Id, models: z.array(z.string()).readonly(), usage: TokenCountsAnswer }),
);

const shown = { usage: TokenCountsAnswer, question: OpenQuestion.nullable() };
const SessionRunAnswer = named('SessionRun', z.strictObject({ ...SessionRun.unwrap().shape, ...shown }));
const WorkflowRunAnswer = named(
  'WorkflowRun',
  z.strictObject({ ...WorkflowRun.unwrap().shape, ...shown, steps: z.array(StepEffort).readonly() }),
);
export const RunAnswer = z.discriminatedUnion('kind', [SessionRunAnswer, WorkflowRunAnswer]);
