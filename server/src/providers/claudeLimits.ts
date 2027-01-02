import { z } from 'zod';
import { ExpectedError } from '../core/errors.ts';
import type { LimitQuestion, LimitReading } from '../core/providers.ts';
import type { LimitWindowKind } from '../core/usage.ts';
import { AwareDatetime } from './limitTimes.ts';
import { valueIn } from './lines.ts';

const REQUEST_ID = 'nightdokk-limits';
const REQUEST = `{"type": "control_request", "request_id": "${REQUEST_ID}", "request": {"subtype": "get_usage"}}`;
const OPTIONS = [
  '--print',
  '--input-format',
  'stream-json',
  '--output-format',
  'stream-json',
  '--verbose',
  '--no-session-persistence',
  '--strict-mcp-config',
  '--setting-sources',
  '',
];

const Window = z.object({
  utilization: z.number().min(0).nullish(),
  resets_at: AwareDatetime.nullish(),
});

const Windows = z.object({ five_hour: Window.nullish(), seven_day: Window.nullish() });

const Usage = z.object({ rate_limits_available: z.boolean(), rate_limits: Windows.nullish() });

const Reply = z.object({ subtype: z.string(), request_id: z.string(), response: Usage.nullish() });

const Answer = z.object({ type: z.literal('control_response'), response: Reply });

function reading(kind: LimitWindowKind, window: z.output<typeof Window> | null | undefined): LimitReading[] {
  const used = window?.utilization;
  if (used === null || used === undefined) return [];
  return [{ window_kind: kind, remaining_pct: Math.max(0, 100 - used), resets_at: window?.resets_at ?? null }];
}

function readAnswer(line: string): readonly LimitReading[] | null {
  const reply = valueIn(line, Answer)?.response;
  if (reply?.request_id !== REQUEST_ID) return null;
  const usage = reply.response;
  if (usage?.rate_limits_available === false) return [];
  const windows = usage?.rate_limits;
  if (!windows) throw new ExpectedError(`Claude could not read its usage limits: ${line.trim()}`);
  return [...reading('5h', windows.five_hour), ...reading('7d', windows.seven_day)];
}

export const claudeLimitQuestion = (binary: string): LimitQuestion => ({
  command: [binary, ...OPTIONS],
  input_lines: [REQUEST],
  readAnswer,
});
