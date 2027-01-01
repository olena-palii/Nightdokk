import { z } from 'zod';
import { Id } from './ids.ts';
import { change, model } from './model.ts';
import { CommitSha } from './project.ts';
import { SessionState, TERMINAL_STATES, transition } from './stateMachine.ts';
import { Time } from './time.ts';

const Count = z.int().min(0);
const BRANCH_PREFIX = 'nightdokk/';

export const PausedLimitInfo = model({ resume_at: Time });
export type PausedLimitInfo = z.infer<typeof PausedLimitInfo>;

export const BranchFetchDone = model({
  kind: z.enum(['fetched', 'up_to_date', 'no_workspace']),
  at: Time,
  head: CommitSha.nullable().default(null),
});
export type BranchFetchDone = z.infer<typeof BranchFetchDone>;
export const BranchFetchFailed = model({ kind: z.literal('failed'), at: Time, error: z.string() });
export const BranchFetchRefused = model({
  kind: z.literal('forbidden_mention'),
  at: Time,
  report: z.string(),
});
export const BranchFetch = z.discriminatedUnion('kind', [BranchFetchDone, BranchFetchFailed, BranchFetchRefused]);
export type BranchFetch = z.infer<typeof BranchFetch>;

export const OrchestratorLink = model({ run_id: Id, step_id: z.string().min(1) });
export type OrchestratorLink = z.infer<typeof OrchestratorLink>;

export const StopKind = z.enum(['sign_in', 'time_limit', 'cost_limit', 'stalled']);
export type StopKind = z.infer<typeof StopKind>;

export const ResumeProblem = model({
  kind: z.enum(['node_unavailable', 'no_connection', 'signed_out', 'overloaded', 'retrying']),
  error: z.string(),
});
export type ResumeProblem = z.infer<typeof ResumeProblem>;

export const Recovery = model({
  retries: Count.default(0),
  continued: z.boolean().default(false),
  limit_reset: Time.nullable().default(null),
  next_limit_try: Time.nullable().default(null),
  overloads: Count.default(0),
  failed_resumes: Count.default(0),
  outside_stops: Count.default(0),
  lost_connections: Count.default(0),
  conversation_lost: z.boolean().default(false),
  problem: ResumeProblem.nullable().default(null),
});
export type Recovery = z.infer<typeof Recovery>;

export const SessionStop = model({ number: z.int().min(1), kind: StopKind, acknowledged: z.boolean().default(false) });
export type SessionStop = z.infer<typeof SessionStop>;

const sessionFields = z.strictObject({
  id: Id,
  node_id: Id,
  project_id: Id,
  snapshot_id: Id,
  orchestrator: OrchestratorLink.nullable().default(null),
  title: z.string().min(1),
  provider: z.string().min(1),
  agent: z.string().min(1),
  mode: z.string().min(1),
  state: SessionState,
  cancelling: z.boolean().default(false),
  archiving: z.boolean().default(false),
  ending: z.boolean().default(false),
  archived_at: Time.nullable().default(null),
  paused_limit: PausedLimitInfo.nullable().default(null),
  question_id: z.int().min(1).nullable().default(null),
  provider_session_id: z.string().nullable().default(null),
  container_id: z.string().nullable().default(null),
  needs_graphics: z.boolean().default(false),
  pinned: z.boolean().default(false),
  stream_line_offset: Count.default(0),
  source_ref: z.string().min(1),
  branch_name: z.string().min(1),
  branch_fetch: BranchFetch.nullable().default(null),
  stop: SessionStop.nullable().default(null),
  stop_count: Count.default(0),
  recovery: Recovery.prefault({}),
  last_activity_at: Time.nullable().default(null),
  open_tool_calls: Count.default(0),
  error_message: z.string().nullable().default(null),
  started_at: Time.nullable().default(null),
  finished_at: Time.nullable().default(null),
  created_at: Time,
  updated_at: Time,
});
type Fields = Readonly<z.infer<typeof sessionFields>>;

const isOver = ({ state, archived_at }: Fields): boolean => TERMINAL_STATES.has(state) || archived_at !== null;

const branchesOf = ({ id, orchestrator }: Fields): string[] =>
  [orchestrator?.run_id, id].filter((owner) => owner !== undefined).map((owner) => `${BRANCH_PREFIX}${owner}`);

const RULES: readonly (readonly [(session: Fields) => boolean, string])[] = [
  [
    ({ paused_limit, state }) => (paused_limit !== null) === (state === 'paused_limit'),
    "paused_limit must be set if and only if state is 'paused_limit'",
  ],
  [
    ({ question_id, state }) => question_id === null || state === 'waiting_input',
    "question_id must only be set when state is 'waiting_input'",
  ],
  [(session) => session.branch_fetch === null || isOver(session), 'branch_fetch must only be set when the session is over'],
  [({ stop, state }) => stop === null || state === 'failed', 'stop must only be set when the session failed'],
  [({ stop, stop_count }) => stop === null || stop.number === stop_count, 'stop must be the latest stop'],
];

export const Session = sessionFields
  .superRefine((session, context) => {
    const broken = RULES.filter(([holds]) => !holds(session)).map(([, message]) => message);
    const branches = branchesOf(session);
    if (!branches.includes(session.branch_name)) broken.push(`branch_name must be '${branches[0] ?? ''}'`);
    for (const message of broken) context.addIssue({ code: 'custom', message });
  })
  .readonly();
export type Session = z.infer<typeof Session>;

export function changeSession(session: Session, changes: Partial<Session>): Session {
  const { state } = changes;
  if (state !== undefined && state !== session.state) transition(session.state, state, { ofRun: session.orchestrator !== null });
  return change(Session, session, changes);
}

export const isClosing = ({ cancelling, archiving }: Session): boolean => cancelling || archiving;

export const isFinishing = (session: Session): boolean => isClosing(session) || session.ending;

export const workspaceId = ({ branch_name }: Session): string => branch_name.slice(BRANCH_PREFIX.length);
