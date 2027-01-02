import { z } from 'zod';
import { ExpectedError } from '../core/errors.ts';
import type { LimitQuestion, LimitReading } from '../core/providers.ts';
import type { LimitWindowKind } from '../core/usage.ts';
import { AwareDatetime, TimeInNumbers } from './limitTimes.ts';
import { valueIn, Whole } from './lines.ts';

const REQUEST_ID = 1;
const SIGN_IN_NEEDED = 'authentication required to read rate limits';
const INPUT = [
  '{"method": "initialize", "id": 0, "params": {"clientInfo": {"name": "nightdokk", "title": "Nightdokk", "version": "0"}}}',
  '{"method": "initialized"}',
  `{"method": "account/rateLimits/read", "id": ${String(REQUEST_ID)}}`,
];
const AGENTS_LIMIT = 'codex';
const KINDS = new Map<number | null, LimitWindowKind>([
  [5 * 60, '5h'],
  [7 * 24 * 60, '7d'],
]);

const Window = z.object({
  usedPercent: z.number().min(0),
  resetsAt: z.union([TimeInNumbers, AwareDatetime]).nullish(),
  windowDurationMins: Whole.nullish(),
});
type Window = z.output<typeof Window>;

const Limit = z.object({ limitId: z.string().nullish(), primary: Window.nullish(), secondary: Window.nullish() });
type Limit = z.output<typeof Limit>;

const Limits = z.object({
  rateLimits: Limit.nullish(),
  rateLimitsByLimitId: z.record(z.string(), Limit.nullable()).nullish(),
});
type Limits = z.output<typeof Limits>;

const Failure = z.object({ message: z.string() });

const Reply = z.object({ id: Whole, result: Limits.nullish(), error: Failure.nullish() });

function reading(window: Window | null | undefined): LimitReading[] {
  const kind = KINDS.get(window?.windowDurationMins ?? null);
  if (!window || kind === undefined) return [];
  return [{ window_kind: kind, remaining_pct: Math.max(0, 100 - window.usedPercent), resets_at: window.resetsAt ?? null }];
}

function agentsLimit({ rateLimits: main, rateLimitsByLimitId: byId }: Limits): Limit | null {
  const named = byId?.[AGENTS_LIMIT];
  if (named) return named;
  return main && (main.limitId ?? AGENTS_LIMIT) === AGENTS_LIMIT ? main : null;
}

function readAnswer(line: string): readonly LimitReading[] | null {
  const reply = valueIn(line, Reply);
  if (reply?.id !== REQUEST_ID || (!reply.result && !reply.error)) return null;
  const { result, error } = reply;
  if (error && !error.message.endsWith(SIGN_IN_NEEDED)) {
    throw new ExpectedError(`Codex could not read its usage limits: ${error.message}`);
  }
  const limit = result ? agentsLimit(result) : null;
  return [...reading(limit?.primary), ...reading(limit?.secondary)];
}

export const codexLimitQuestion = (binary: string): LimitQuestion => ({
  command: [binary, 'app-server'],
  input_lines: INPUT,
  readAnswer,
});
