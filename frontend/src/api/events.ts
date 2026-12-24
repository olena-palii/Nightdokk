import type { components } from './schema';
import type { EventKind, EventPayloads, SessionEvent, SessionState, TruncatedPayload } from './types';

type Check<Value> = (value: unknown) => value is Value;
type Shape<Value> = { [Key in keyof Value]-?: Check<Value[Key]> };

const EVENT_KINDS: Record<EventKind, true> = {
  state_changed: true,
  tool_call: true,
  input_requested: true,
  user_reply: true,
  warning: true,
  network_blocked: true,
};

const SESSION_STATES: Record<SessionState, true> = {
  queued: true,
  provisioning: true,
  running: true,
  waiting_input: true,
  paused_limit: true,
  paused_user: true,
  completed: true,
  failed: true,
  cancelled: true,
};

const isString = (value: unknown): value is string => typeof value === 'string';
const isEventId = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1;
const isTrue = (value: unknown): value is true => value === true;
const isOffset = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;
const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every(isString);
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1;
const BLOCKED_HOST: Shape<components['schemas']['BlockedHost']> = { host: isString, count: isCount };
const isBlockedHosts = (value: unknown): value is components['schemas']['BlockedHost'][] =>
  Array.isArray(value) && value.length > 0 && value.every((host) => matches(host, BLOCKED_HOST));
const isEventKind = (value: unknown): value is EventKind => isString(value) && Object.hasOwn(EVENT_KINDS, value);
const isSessionState = (value: unknown): value is SessionState => isString(value) && Object.hasOwn(SESSION_STATES, value);

const FRAME: Shape<components['schemas']['DomainEvent']> = {
  id: isEventId,
  session_id: isString,
  kind: isEventKind,
  payload_json: isString,
  created_at: isString,
};

const TRUNCATED: Shape<TruncatedPayload> = { truncated: isTrue };

const PAYLOADS: { [Kind in keyof EventPayloads]: Shape<Exclude<EventPayloads[Kind], TruncatedPayload>> } = {
  state_changed: { state: isSessionState },
  tool_call: { name: isString },
  input_requested: { prompt: isString },
  user_reply: { text: isString, files: isStrings },
  warning: { shape: isString, provider: isString, stream_offset: isOffset },
  network_blocked: { hosts: isBlockedHosts, more_hosts: isOffset },
};

function matches<Value>(value: unknown, shape: Shape<Value>): value is Value {
  if (typeof value !== 'object' || value === null) return false;
  const checks = Object.entries<Check<unknown>>(shape);
  return Object.keys(value).length === checks.length && checks.every(([key, check]) => check(Reflect.get(value, key)));
}

type Candidate = Omit<components['schemas']['DomainEvent'], 'payload_json'> & { payload: unknown };

function hasMatchingPayload(event: Candidate): event is SessionEvent {
  const { kind, payload } = event;
  const shape: Shape<object> = PAYLOADS[kind];
  return matches(payload, TRUNCATED) || matches(payload, shape);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function parseSessionEvent(data: string, sessionId: string): SessionEvent | { problem: string } {
  const frame = parseJson(data);
  if (!matches(frame, FRAME)) return { problem: 'The frame is not a session event' };
  if (frame.session_id !== sessionId) return { problem: 'The event belongs to another session' };
  const { payload_json, ...envelope } = frame;
  const event = { ...envelope, payload: parseJson(payload_json) };
  if (!hasMatchingPayload(event)) return { problem: `The payload does not match its kind, ${envelope.kind}` };
  return event;
}
