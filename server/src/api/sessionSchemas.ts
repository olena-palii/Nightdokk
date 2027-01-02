import { z } from '@hono/zod-openapi';
import { BlockedHost, DomainEvent, EVENT_PAYLOADS, TruncatedPayload } from '../core/events.ts';
import {
  BranchFetchDone,
  BranchFetchFailed,
  BranchFetchRefused,
  OrchestratorLink,
  PausedLimitInfo,
  Recovery,
  ResumeProblem,
  Session,
  SessionStop,
  StopKind,
} from '../core/session.ts';
import { SessionState } from '../core/stateMachine.ts';
import { named } from './describe.ts';

const { state_changed, tool_call, input_requested, user_reply, warning, network_blocked } = EVENT_PAYLOADS;

named('BranchFetchDone', BranchFetchDone);
named('BranchFetchFailed', BranchFetchFailed);
named('BranchFetchRefused', BranchFetchRefused);
named('DomainEvent', DomainEvent);
named('OrchestratorLink', OrchestratorLink);
named('PausedLimitInfo', PausedLimitInfo);
named('Recovery', Recovery);
named('ResumeProblem', ResumeProblem);
named('SessionState', SessionState);
named('SessionStop', SessionStop);
named('StopKind', StopKind);

named('BlockedHost', BlockedHost);
named('TruncatedPayload', TruncatedPayload);
named('StateChangedPayload', state_changed);
named('ToolCallPayload', tool_call);
named('InputRequestedPayload', input_requested);
named('UserReplyPayload', user_reply);
named('WarningPayload', warning);
named('NetworkBlockedPayload', network_blocked);

export const EventPayloads = named(
  'EventPayloads',
  z.object({
    state_changed: z.union([state_changed, TruncatedPayload]),
    tool_call: z.union([tool_call, TruncatedPayload]),
    input_requested: z.union([input_requested, TruncatedPayload]),
    user_reply: z.union([user_reply, TruncatedPayload]),
    warning: z.union([warning, TruncatedPayload]),
    network_blocked: z.union([network_blocked, TruncatedPayload]),
  }),
);

export const SessionAnswer = named('Session', z.strictObject({ ...Session.unwrap().shape, pr_url: z.string().nullable() }));

export const answerOf = (session: Session): z.output<typeof SessionAnswer> => ({ ...session, pr_url: null });
