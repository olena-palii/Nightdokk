import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

export const root = path.resolve(import.meta.dirname, '..');
const frontend = createRequire(path.join(root, 'frontend/package.json'));
const { default: openapiTS, astToString } = frontend('openapi-typescript');
const ts = frontend('typescript');
const prettier = frontend('prettier');

export function readSchema(module) {
  const schema = execFileSync('uv', ['run', '--frozen', 'python', '-m', module], {
    cwd: path.join(root, 'backend'),
    encoding: 'utf8',
  });
  return JSON.parse(schema);
}

export async function formatted(target, code) {
  return prettier.format(code, { ...(await prettier.resolveConfig(target)), filepath: target });
}

export async function typesOf(target, schema, keep = () => true) {
  const nodes = await openapiTS(schema, { defaultNonNullable: false });
  const code = astToString(nodes.filter((node) => keep(node.name?.text)));
  const source = ts.createSourceFile(target, code, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
  return ts.createPrinter({ removeComments: true }).printFile(source);
}

export function writeOrCheck(files, command) {
  const isCheck = process.argv.includes('--check');
  for (const [target, generated] of files) {
    if (!isCheck) {
      writeFileSync(target, generated);
    } else if (readFileSync(target, 'utf8') !== generated) {
      console.error(`${path.relative(root, target)} is out of date with the backend: run \`npm run ${command}\` and commit the result`);
      process.exitCode = 1;
    }
  }
}
