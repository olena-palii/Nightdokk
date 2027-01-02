import { z } from 'zod';
import { InvalidValueError } from './errors.ts';

export class InvalidDataError extends InvalidValueError {
  override readonly name = 'InvalidDataError';
  constructor(cause: z.ZodError | SyntaxError) {
    super(cause instanceof z.ZodError ? z.prettifyError(cause) : `Not JSON: ${cause.message}`, { cause });
  }
}

export function read<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const found = schema.safeParse(value);
  if (!found.success) throw new InvalidDataError(found.error);
  return found.data;
}

export function readJson<S extends z.ZodType>(schema: S, text: string): z.output<S> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new InvalidDataError(error as SyntaxError);
  }
  return read(schema, value);
}

export function create<S extends z.ZodType>(schema: S, fields: z.input<S>): z.output<S> {
  return read(schema, fields);
}

export function change<S extends z.ZodType<object>>(schema: S, value: z.output<S>, changes: Partial<z.output<S>>): z.output<S> {
  const unset = Object.entries(changes).find(([, changed]) => changed === undefined);
  if (unset !== undefined) throw new InvalidValueError(`A change of ${unset[0]} needs a value`);
  return read(schema, { ...value, ...changes });
}

export const model = <T extends z.core.$ZodLooseShape>(shape: T) => z.strictObject(shape).readonly();
