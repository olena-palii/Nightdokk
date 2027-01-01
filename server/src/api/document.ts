import { type OpenAPIHono, z } from '@hono/zod-openapi';
import { reference } from './describe.ts';

type Json = { [key: string]: unknown };
type Direction = 'input' | 'output';

const isJson = (value: unknown): value is Json => typeof value === 'object' && value !== null;

function namesIn(value: unknown): string[] {
  if (!isJson(value)) return [];
  const own = typeof value.$ref === 'string' ? [value.$ref.slice(value.$ref.lastIndexOf('/') + 1)] : [];
  return [...own, ...Object.values(value).flatMap(namesIn)];
}

function hideWhatZodAdds(schema: z.core.$ZodType, shown: z.core.JSONSchema.BaseSchema): void {
  delete shown.readOnly;
  if (shown.format !== undefined) delete shown.pattern;
  if (shown.maximum === Number.MAX_SAFE_INTEGER) delete shown.maximum;
  if (shown.minimum === Number.MIN_SAFE_INTEGER) delete shown.minimum;
  if (shown.default === null) delete shown.default;
  if (schema instanceof z.ZodRecord) delete shown.propertyNames;
  if (schema instanceof z.ZodObject && schema.def.catchall === undefined) delete shown.additionalProperties;
}

function nameTheKinds(schema: z.core.$ZodType, shown: z.core.JSONSchema.BaseSchema): void {
  if (!(schema instanceof z.ZodDiscriminatedUnion)) return;
  const { discriminator: propertyName, options } = schema.def;
  const mapping = options.flatMap((option, index) =>
    [...(option._zod.propValues?.[propertyName] ?? [])].map((value) => [String(value), shown.oneOf?.[index]?.$ref] as const),
  );
  shown.discriminator = { propertyName, mapping: Object.fromEntries(mapping) };
}

function schemasFor(io: Direction): Json {
  const { schemas } = z.toJSONSchema(z.globalRegistry, {
    io,
    uri: (name) => `#/components/schemas/${name}`,
    override: ({ zodSchema, jsonSchema }) => {
      hideWhatZodAdds(zodSchema, jsonSchema);
      nameTheKinds(zodSchema, jsonSchema);
    },
  });
  for (const schema of Object.values(schemas)) {
    delete schema.$id;
    delete schema.$schema;
  }
  return schemas;
}

function usedBy(value: unknown, schemas: Json): Json {
  const used = new Map<string, unknown>();
  const open = namesIn(value);
  for (let name = open.pop(); name !== undefined; name = open.pop()) {
    if (used.has(name)) continue;
    if (!Object.hasOwn(schemas, name)) throw new Error(`No schema has the name ${name}`);
    used.set(name, schemas[name]);
    open.push(...namesIn(schemas[name]));
  }
  return Object.fromEntries(used);
}

export function apiDocument(app: OpenAPIHono, info: { title: string; version: string }, shownToo: readonly z.ZodType[] = []): Json {
  const { paths = {} } = app.getOpenAPI31Document({ openapi: '3.1.0', info });
  const operations = Object.values(paths).flatMap((methods) => Object.values(methods as Json).filter(isJson));
  const asked = usedBy(
    operations.map(({ parameters, requestBody }) => [parameters, requestBody]),
    schemasFor('input'),
  );
  const answered = usedBy([operations.map(({ responses }) => responses), shownToo.map(reference)], schemasFor('output'));
  const twofold = Object.keys(asked).find((name) => name in answered && JSON.stringify(asked[name]) !== JSON.stringify(answered[name]));
  if (twofold !== undefined) throw new Error(`${twofold} differs between a request and an answer: give each a schema with its own name`);
  return { openapi: '3.1.0', info, paths, components: { schemas: { ...asked, ...answered } } };
}
