import path from 'node:path';
import { formatted, readSchema, root, typesOf, writeOrCheck } from './generated-types.mjs';

const target = path.join(root, 'frontend/src/api/schema.ts');
const types = await typesOf(target, readSchema('nightdokk.api_schema'));
writeOrCheck([[target, await formatted(target, types)]], 'api-types');
