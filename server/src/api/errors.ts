import type { z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { ContainerNotStoppedError, InvalidValueError, NodeUnavailableError, NotFoundError, StoppingError } from '../core/errors.ts';
import type { Log } from '../core/log.ts';

type ErrorKind = abstract new (...values: never[]) => Error;
type ErrorKinds = ErrorKind | readonly ErrorKind[];
type Statuses = readonly (readonly [ErrorKinds, ContentfulStatusCode])[];

export const UNAVAILABLE: readonly ErrorKind[] = [StoppingError, NodeUnavailableError, ContainerNotStoppedError];

export const MISSING_OR_REFUSED: Statuses = [
  [NotFoundError, 404],
  [InvalidValueError, 409],
];

const isOneOf = (error: unknown, kinds: ErrorKinds): error is Error => [kinds].flat().some((kind) => error instanceof kind);

export async function httpErrors<T>(statuses: Statuses, work: () => T | Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const found = statuses.find(([kinds]) => isOneOf(error, kinds));
    if (found === undefined) throw error;
    throw new HTTPException(found[1], { message: (error as Error).message, cause: error });
  }
}

type RequestPart = 'path' | 'query' | 'header' | 'cookie' | 'body';

const valueAt = (value: unknown, path: readonly PropertyKey[]): unknown =>
  path.reduce((found, key) => (typeof found === 'object' && found !== null ? (Reflect.get(found, key) as unknown) : undefined), value) ??
  null;

class InvalidInputError extends Error {
  override readonly name = 'InvalidInputError';
  readonly detail: { type: string; loc: (string | number)[]; msg: string; input: unknown }[];
  constructor(part: RequestPart, { issues }: z.core.$ZodError, value: unknown) {
    super('The input is not valid');
    this.detail = issues.map(({ code, path, message }) => ({
      type: code,
      loc: [part, ...path.map((key) => (typeof key === 'symbol' ? String(key) : key))],
      msg: message,
      input: valueAt(value, path),
    }));
  }
}

export function readInput<S extends z.ZodType>(schema: S, value: unknown, part: RequestPart): z.output<S> {
  const found = schema.safeParse(value);
  if (!found.success) throw new InvalidInputError(part, found.error, value);
  return found.data;
}

const PARTS: Readonly<Record<string, RequestPart>> = { param: 'path', query: 'query', header: 'header', cookie: 'cookie' };

export function refuseInvalidInput(
  result: { target: string; data?: unknown } & ({ success: true } | { success: false; error: z.core.$ZodError }),
): undefined {
  if (!result.success) throw new InvalidInputError(PARTS[result.target] ?? 'body', result.error, result.data);
}

export const answerError =
  (log: Log) =>
  (error: Error, c: Context): Response => {
    if (error instanceof InvalidInputError) return c.json({ detail: error.detail }, 422);
    if (error instanceof HTTPException) return c.json({ detail: error.message }, error.status);
    log.error(`${c.req.method} ${c.req.path} failed`, error);
    return c.text('Internal Server Error', 500);
  };
