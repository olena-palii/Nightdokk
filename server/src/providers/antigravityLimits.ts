import { z } from 'zod';
import { ExpectedError } from '../core/errors.ts';
import type { LimitQuestion, LimitReading } from '../core/providers.ts';
import { timeOf } from '../core/time.ts';
import type { LimitWindowKind } from '../core/usage.ts';
import { AwareDatetime } from './limitTimes.ts';
import { valueIn } from './lines.ts';

const SIGNED_OUT = 'Error: Please sign in';
const NOT_REPORTED = 'contact your administrator for usage details';
const NOT_STARTED = timeOf(new Date(0));

const Name = z.object({ id: z.string() });

const Bucket = z.object({ remaining_fraction: z.number().min(0).max(1), reset_time: AwareDatetime.nullish() });

const FiveHours = Bucket.extend({ window: z.literal('5h') });
const Week = Bucket.extend({ window: z.literal('weekly') });

const AGENTS_BUCKETS = new Map<string, { readonly kind: LimitWindowKind; readonly shape: typeof FiveHours | typeof Week }>([
  ['gemini-5h', { kind: '5h', shape: FiveHours }],
  ['gemini-weekly', { kind: '7d', shape: Week }],
]);

const Group = z.object({
  description: z.string().nullish(),
  buckets: z.array(z.record(z.string(), z.unknown())).nullish(),
});

const Answer = z.object({
  status: z.literal('SUCCESS'),
  command: z.object({ name: z.literal('usage'), data: z.object({ groups: z.array(Group) }) }),
});

function reading(bucket: Readonly<Record<string, unknown>>): LimitReading[] | null {
  const name = Name.safeParse(bucket).data?.id;
  if (name === undefined) return null;
  const expected = AGENTS_BUCKETS.get(name);
  if (expected === undefined || bucket.disabled === true) return [];
  const found = expected.shape.safeParse(bucket).data;
  if (found === undefined) return null;
  const reset = found.reset_time === NOT_STARTED ? null : (found.reset_time ?? null);
  return [{ window_kind: expected.kind, remaining_pct: found.remaining_fraction * 100, resets_at: reset }];
}

function readAnswer(line: string): readonly LimitReading[] | null {
  if (line.startsWith(SIGNED_OUT)) return [];
  const groups = valueIn(line, Answer)?.command.data.groups;
  if (groups === undefined) return null;
  const buckets = groups.flatMap((group) => group.buckets ?? []);
  const readings = buckets.map(reading);
  if (readings.includes(null)) return null;
  const isExplained = groups.some(({ description }) => description?.toLowerCase().includes(NOT_REPORTED));
  if (buckets.length === 0 && !isExplained) {
    throw new ExpectedError(`Antigravity answered without any usage limits: ${line.trim()}`);
  }
  return readings.flatMap((found) => found ?? []);
}

export const antigravityLimitQuestion = (binary: string): LimitQuestion => ({
  command: ['/bin/sh', '-c', '"$0" usage --json | tr -d \'\\n\'', binary],
  input_lines: [],
  readAnswer,
});
