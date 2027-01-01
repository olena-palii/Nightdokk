import { isDeepStrictEqual } from 'node:util';

const ONLY_TEXT = new Set(['title', 'summary', 'description', 'tags', 'contentMediaType', 'contentEncoding']);
const BY_NAME = new Set(['properties', 'schemas']);

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

function withOneType(schema) {
  if (!Array.isArray(schema.type)) return schema;
  const { type, ...rest } = schema;
  return { ...rest, anyOf: type.map((name) => ({ type: name })) };
}

export function plain(value, keysAreNames = false) {
  if (Array.isArray(value)) return value.map((item) => plain(item));
  if (!isObject(value)) return value;
  const entries = Object.entries(keysAreNames ? value : withOneType(value));
  const saysNothing = ([key, item]) =>
    ONLY_TEXT.has(key) || (key === 'default' && 'const' in value) || (key === 'properties' && Object.keys(item).length === 0);
  const kept = entries.filter((entry) => keysAreNames || !saysNothing(entry));
  return Object.fromEntries(
    kept.map(([key, item]) => [
      key,
      key === 'required' && Array.isArray(item) ? item.toSorted() : plain(item, !keysAreNames && BY_NAME.has(key)),
    ]),
  );
}

export function operationsOf({ paths }) {
  const named = Object.entries(paths).flatMap(([path, methods]) =>
    Object.entries(methods).map(([method, operation]) => [`${method.toUpperCase()} ${path}`, operation]),
  );
  return new Map(named);
}

function difference(python, server, place) {
  if (isDeepStrictEqual(python, server)) return [];
  if (!isObject(python) || !isObject(server)) {
    return [`${place}: Python has ${JSON.stringify(python)}, the server has ${JSON.stringify(server)}`];
  }
  const keys = new Set([...Object.keys(python), ...Object.keys(server)]);
  return [...keys].flatMap((key) => difference(python[key], server[key], `${place} > ${key}`));
}

export function compareApis(python, server, missing) {
  const [wanted, present, left] = [operationsOf(python), operationsOf(server), new Set(missing)];
  const listed = [
    ...[...present.keys()].filter((name) => !wanted.has(name)).map((name) => `${name}: Python does not have it`),
    ...[...left].filter((name) => !wanted.has(name)).map((name) => `${name}: in the list of missing paths, but Python does not have it`),
    ...[...left].filter((name) => present.has(name)).map((name) => `${name}: no longer missing, remove it from the list`),
    ...[...wanted.keys()].filter((name) => !present.has(name) && !left.has(name)).map((name) => `${name}: the server does not have it`),
  ];
  const operations = [...present].filter(([name]) => wanted.has(name));
  const schemas = Object.entries(server.components.schemas);
  return [
    ...listed,
    ...operations.flatMap(([name, operation]) => difference(plain(wanted.get(name)), plain(operation), name)),
    ...schemas.flatMap(([name, schema]) => difference(plain(python.components.schemas[name]), plain(schema), name)),
  ];
}

const sorted = (value) =>
  Array.isArray(value)
    ? value.map(sorted)
    : isObject(value)
      ? Object.fromEntries(
          Object.entries(value)
            .toSorted(([a], [b]) => (a < b ? -1 : 1))
            .map(([key, item]) => [key, sorted(item)]),
        )
      : value;

export function withServerParts(python, server) {
  const paths = { ...python.paths };
  for (const [path, methods] of Object.entries(server.paths)) paths[path] = { ...paths[path], ...methods };
  return sorted({
    ...python,
    paths,
    components: { ...python.components, schemas: { ...python.components.schemas, ...server.components.schemas } },
  });
}
