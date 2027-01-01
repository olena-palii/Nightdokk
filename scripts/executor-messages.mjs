import path from 'node:path';
import { formatted, readSchema, root, typesOf, writeOrCheck } from './generated-types.mjs';

const folder = path.join(root, 'server/src/executor');
const schemaFile = path.join(folder, 'messages.schema.json');
const typesFile = path.join(folder, 'messages.ts');

function asOpenApi({ $defs }) {
  const schemas = JSON.parse(JSON.stringify($defs).replaceAll('"#/$defs/', '"#/components/schemas/'));
  return { openapi: '3.1.0', info: { title: 'Messages', version: '1' }, paths: {}, components: { schemas } };
}

const schema = readSchema('nightdokk.executor.schema');
const types = await typesOf(typesFile, asOpenApi(schema), (name) => name === 'components');
const limit = `export const MAX_LINE_BYTES = ${schema.max_line_bytes};`;
writeOrCheck(
  [
    [schemaFile, await formatted(schemaFile, JSON.stringify(schema))],
    [typesFile, await formatted(typesFile, `${limit}\n\n${types}`)],
  ],
  'executor-messages',
);
