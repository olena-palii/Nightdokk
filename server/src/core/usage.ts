import { z } from 'zod';
import { Id } from './ids.ts';
import { model } from './model.ts';
import { Time } from './time.ts';

const Count = z.int().min(0);
const Name = z.string().min(1);

export const TokenCounts = model({
  input_tokens: Count,
  output_tokens: Count,
  cache_read_tokens: Count.default(0),
  cache_write_tokens: Count.default(0),
});
export type TokenCounts = z.infer<typeof TokenCounts>;

export const TokenUsage = model({
  ...TokenCounts.unwrap().shape,
  id: z.int().min(1),
  session_id: Id,
  provider: Name,
  account_id: Name,
  model: Name.nullable().default(null),
  cache_read_tokens: Count,
  cache_write_tokens: Count,
  recorded_at: Time,
});
export type TokenUsage = z.infer<typeof TokenUsage>;

export interface UsageRecord {
  readonly session_id: string;
  readonly provider: string;
  readonly account_id: string;
  readonly model: string | null;
  readonly counts: TokenCounts;
  readonly recorded_at: Time;
  readonly total_key: readonly [conversation: string, total: string];
}

export const LimitWindowKind = z.enum(['5h', '7d']);
export type LimitWindowKind = z.infer<typeof LimitWindowKind>;
export const LimitSource = z.enum(['provider_telemetry', 'rate_limit_signal']);
export type LimitSource = z.infer<typeof LimitSource>;

export const LimitWindow = z
  .strictObject({
    provider: Name,
    account_id: Name,
    window_kind: LimitWindowKind,
    remaining_pct: z.number().min(0).max(100).nullable().default(null),
    resets_at: Time.nullable().default(null),
    source: LimitSource,
    updated_at: Time,
  })
  .refine(
    ({ source, remaining_pct }) => source !== 'rate_limit_signal' || remaining_pct === 0,
    'rate_limit_signal must report remaining_pct == 0.0',
  )
  .readonly();
export type LimitWindow = z.infer<typeof LimitWindow>;
