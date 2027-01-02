import { z } from '@hono/zod-openapi';

const SCHEMAS = '#/components/schemas/';

export function named<S extends z.ZodType>(name: string, schema: S): S {
  z.globalRegistry.add(schema, { id: name });
  return schema;
}

export function reference(schema: z.ZodType): { $ref: string } {
  const name = z.globalRegistry.get(schema)?.id;
  if (name === undefined) throw new Error('A schema needs a name before something refers to it');
  return { $ref: `${SCHEMAS}${name}` };
}

interface Operation<M extends string, P extends string> {
  readonly name: string;
  readonly method: M;
  readonly path: P;
}

export const operation = <const M extends 'get' | 'post' | 'put' | 'delete', const P extends string>({
  name,
  method,
  path,
}: Operation<M, P>) => ({
  method,
  path,
  operationId: `${`${name}${path}`.replaceAll(/\W/g, '_')}_${method}`,
});

export const answer = <S extends z.ZodType>(schema: S) => ({
  description: 'Successful Response',
  content: { 'application/json': { schema } },
});

export const jsonBody = <S extends z.ZodType>(schema: S) => ({
  required: true as const,
  content: { 'application/json': { schema } },
});

const ValidationError = named(
  'ValidationError',
  z.object({
    loc: z.array(z.union([z.string(), z.int()])),
    msg: z.string(),
    type: z.string(),
    input: z.unknown().optional(),
    ctx: z.object({}).optional(),
  }),
);
const HTTPValidationError = named('HTTPValidationError', z.object({ detail: z.array(ValidationError).optional() }));

export const INVALID_INPUT = {
  422: { description: 'Validation Error', content: { 'application/json': { schema: reference(HTTPValidationError) } } },
} as const;

export const orNull = <S extends z.ZodType>(schema: S) => z.union([schema, z.null()]);

const WHOLE_NUMBER = /^\s*[+-]?\d+\s*$/;

export const numberFromText = <S extends z.ZodType>(schema: S) =>
  z.preprocess((value) => (typeof value === 'string' && WHOLE_NUMBER.test(value) ? Number(value) : value), schema);

const ID_WITHOUT_DASHES = /^([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})$/i;

export const idWithOrWithoutDashes = <S extends z.ZodType>(schema: S) =>
  z.preprocess((value) => (typeof value === 'string' ? value.replace(ID_WITHOUT_DASHES, '$1-$2-$3-$4-$5') : value), schema);

const YES_OR_NO = new Map([
  ...['1', 't', 'true', 'y', 'yes', 'on'].map((text) => [text, true] as const),
  ...['0', 'f', 'false', 'n', 'no', 'off'].map((text) => [text, false] as const),
]);

export const yesOrNoFromText = <S extends z.ZodType>(schema: S) =>
  z.preprocess((value) => (typeof value === 'string' ? (YES_OR_NO.get(value.toLowerCase()) ?? value) : value), schema);
