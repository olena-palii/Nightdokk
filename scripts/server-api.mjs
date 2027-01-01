import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { formatted, readSchema, root, typesOf } from './generated-types.mjs';
import { compareApis, operationsOf, withServerParts } from './server-api/compare.mjs';

const typesFile = path.join(root, 'frontend/src/api/schema.ts');
const listFile = path.join(root, 'scripts/server-api/missing-paths.txt');

const python = readSchema('nightdokk.api_schema');
const server = JSON.parse(execFileSync(process.execPath, ['server/src/start/apiSchema.ts'], { cwd: root, encoding: 'utf8' }));
const missing = readFileSync(listFile, 'utf8').split('\n').filter(Boolean);

const problems = compareApis(python, server, missing);
if (problems.length === 0) {
  const types = await formatted(typesFile, await typesOf(typesFile, withServerParts(python, server)));
  if (types !== readFileSync(typesFile, 'utf8')) problems.push('The types for the pages, frontend/src/api/schema.ts, would change');
}

for (const problem of problems) console.error(problem);
if (problems.length > 0) process.exitCode = 1;
else console.log(`${operationsOf(server).size} endpoints answer as in Python, ${missing.length} are missing`);
