import { z } from 'zod';
import { Id } from '../../core/ids.ts';
import { model } from '../../core/model.ts';
import { MAX_TAG, MAX_TAGS, normalizeTags } from '../../core/runStart.ts';
import { countCharacters, textOf } from '../../core/text.ts';
import { Time } from '../../core/time.ts';

const MAX_TITLE = 200;
const MAX_TEXT = 4000;

const trimmed = (maxLength: number) => z.preprocess((value) => (typeof value === 'string' ? value.trim() : value), textOf(1, maxLength));

const Priority = z.enum(['P0', 'P1', 'P2', 'P3', 'P4']);

const Tags = z
  .array(z.string())
  .max(MAX_TAGS)
  .overwrite(normalizeTags)
  .refine((tags) => tags.every((tag) => countCharacters(tag) <= MAX_TAG), `A tag is at most ${String(MAX_TAG)} characters`);

export const NewIssue = model({
  title: trimmed(MAX_TITLE),
  details: z
    .string()
    .refine((text) => countCharacters(text) <= MAX_TEXT, `Too long: at most ${String(MAX_TEXT)} characters`)
    .meta({ maxLength: MAX_TEXT })
    .default(''),
  priority: Priority,
  tags: Tags.optional(),
  process_cause: trimmed(MAX_TEXT).nullable().default(null),
});
export type NewIssue = z.infer<typeof NewIssue>;

export const Decision = model({
  kind: z.enum(['fix_now', 'out_of_plan', 'not_a_problem', 'duplicate', 'deferred', 'needs_you']),
  reason: trimmed(MAX_TEXT),
  useful: z.boolean().nullable().default(null),
});
export type Decision = z.infer<typeof Decision>;

export const Issue = model({
  id: Id,
  run_id: Id,
  source: z.enum(['user', 'review', 'check', 'coordinator']),
  found_by: z.string().nullable(),
  title: z.string(),
  details: z.string(),
  priority: Priority,
  tags: z.array(z.string()).readonly(),
  decision: Decision.nullable(),
  process_cause: z.string().nullable(),
  created_at: Time,
});
export type Issue = z.infer<typeof Issue>;
