import { z } from 'zod';
import type { ProviderEvent } from '../core/providers.ts';

export type WarningEvent = Extract<ProviderEvent, { kind: 'warning' }>;

export const TokenCount = z.int().min(0);
export const Whole = z.number().refine(Number.isInteger);

const TAG = /^[A-Za-z0-9_.-]{1,40}$/;
const SHAPE_KEYS = ['type', 'event', 'subtype'] as const;
const NESTED_KEYS = [
  ['item', 'type'],
  ['step_update', 'step_type'],
  ['result', 'status'],
] as const;

export const tag = (value: unknown): string | null => (typeof value === 'string' && TAG.test(value) ? value : null);

const fields = (value: unknown): Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

function jsonOf(text: string): { readonly value: unknown } | null {
  try {
    return { value: JSON.parse(text) };
  } catch {
    return null;
  }
}

function shape(line: string): string {
  const parsed = jsonOf(line);
  if (parsed === null) return 'non_json';
  const { value } = parsed;
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value !== 'object') return typeof value;
  const found = fields(value);
  const parts = [...SHAPE_KEYS.map((key) => tag(found[key])), ...NESTED_KEYS.map(([outer, inner]) => tag(fields(found[outer])[inner]))];
  return parts.filter((part) => part !== null).join('/') || 'object_without_type';
}

export function warningFor(line: string, detail = ''): WarningEvent {
  const found = shape(line.trim());
  return { kind: 'warning', shape: detail === '' ? found : `${found} ${detail}` };
}

export function valueIn<S extends z.ZodType>(line: string, schema: S): z.output<S> | null {
  const parsed = jsonOf(line);
  const value = parsed === null ? null : schema.safeParse(parsed.value);
  return value?.success === true ? value.data : null;
}

export function parseLine<S extends z.ZodObject>(
  line: string,
  schema: S,
  read: (line: string, event: z.output<S>) => readonly ProviderEvent[],
): readonly ProviderEvent[] {
  if (line.trim() === '') return [];
  const event = valueIn(line, schema);
  return event === null ? [warningFor(line)] : read(line, event);
}
