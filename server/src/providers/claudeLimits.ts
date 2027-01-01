import { z } from 'zod';
import { ExpectedError } from '../core/errors.ts';
import type { LimitQuestion, LimitReading } from '../core/providers.ts';
import { Time } from '../core/time.ts';
import type { LimitWindowKind } from '../core/usage.ts';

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
const AWARE_TIME = /^(\d{4}-\d{2}-\d{2})[Tt _](\d{2}:\d{2})(:\d{2}(?:[.,]\d+)?)?([Zz]|[+-]\d{2}:?\d{2})$/;

const withColon = (zone: string): string => (zone.length === 5 ? `${zone.slice(0, 3)}:${zone.slice(3)}` : zone);

function isoOf(text: string): string {
  const found = AWARE_TIME.exec(text);
  if (found === null) return text;
  const [, date = '', minute = '', seconds = ':00', zone = ''] = found;
  return `${date}T${minute}${seconds.replace(',', '.')}${withColon(zone.toUpperCase())}`;
}

const AwareDatetime = z.string().transform(isoOf).pipe(Time);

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

function replyIn(line: string): z.output<typeof Reply> | null {
  try {
    return Answer.safeParse(JSON.parse(line)).data?.response ?? null;
  } catch {
    return null;
  }
}

function readAnswer(line: string): readonly LimitReading[] | null {
  const reply = replyIn(line);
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
