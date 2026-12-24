import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const target = path.join(root, 'frontend/src/api/schema.ts');
const frontend = createRequire(path.join(root, 'frontend/package.json'));
const { default: openapiTS, astToString } = frontend('openapi-typescript');
const ts = frontend('typescript');
const prettier = frontend('prettier');

function withoutComments(code) {
  const source = ts.createSourceFile(target, code, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
  return ts.createPrinter({ removeComments: true }).printFile(source);
}

async function generate() {
  const schema = execFileSync('uv', ['run', '--frozen', 'python', '-m', 'nightdokk.api_schema'], {
    cwd: path.join(root, 'backend'),
    encoding: 'utf8',
  });
  const code = withoutComments(astToString(await openapiTS(JSON.parse(schema), { defaultNonNullable: false })));
  return prettier.format(code, { ...(await prettier.resolveConfig(target)), filepath: target });
}

const generated = await generate();
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== generated) {
    console.error('frontend/src/api/schema.ts is out of date with the backend: run `npm run api-types` and commit the result');
    process.exit(1);
  }
} else {
  writeFileSync(target, generated);
}
