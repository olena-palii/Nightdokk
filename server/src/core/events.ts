import { Buffer } from 'node:buffer';
import { z } from 'zod';
import { Id } from './ids.ts';
import { model } from './model.ts';
import { SessionState } from './stateMachine.ts';
import { textOf } from './text.ts';
import { Time } from './time.ts';

const MAX_PAYLOAD_BYTES = 8192;

export const BlockedHost = model({ host: textOf(1, 253), count: z.int().min(1) });
export type BlockedHost = z.infer<typeof BlockedHost>;

export const EVENT_PAYLOADS = {
  state_changed: model({ state: SessionState }),
  tool_call: model({ name: z.string() }),
  input_requested: model({ prompt: z.string() }),
  user_reply: model({ text: z.string(), files: z.array(z.string()).readonly() }),
  warning: model({ shape: z.string(), provider: z.string(), stream_offset: z.int().min(0) }),
  network_blocked: model({ hosts: z.array(BlockedHost).min(1).max(20).readonly(), more_hosts: z.int().min(0) }),
} as const;

export type DomainEventKind = keyof typeof EVENT_PAYLOADS;
export type EventPayloads = { [K in DomainEventKind]: z.infer<(typeof EVENT_PAYLOADS)[K]> };
export type NewEvent = { [K in DomainEventKind]: { kind: K; payload: EventPayloads[K] } }[DomainEventKind];

const DomainEventKind = z.enum(Object.keys(EVENT_PAYLOADS) as [DomainEventKind, ...DomainEventKind[]]);

export const TruncatedPayload = model({ truncated: z.literal(true).default(true) });

export const DomainEvent = model({
  id: z.int().min(1),
  session_id: Id,
  kind: DomainEventKind,
  payload_json: z.string().refine((text) => Buffer.byteLength(text) <= MAX_PAYLOAD_BYTES, 'payload_json must not exceed 8192 UTF-8 bytes'),
  created_at: Time,
});
export type DomainEvent = z.infer<typeof DomainEvent>;
