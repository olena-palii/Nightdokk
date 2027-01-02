import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { expect, it } from 'vitest';

const cwd = fileURLToPath(new URL('.', import.meta.url));
const parserOptions = { projectService: { allowDefaultProject: ['planted.ts'] } };
const eslint = new ESLint({ cwd, overrideConfig: { languageOptions: { parserOptions } } });

const rulesOf = async (code, filePath = 'planted.ts') => {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.map(({ ruleId }) => ruleId);
};

const parameters = ['a', 'b', 'c', 'd', 'e'].map((name) => `${name}: number`).join(', ');
const branches = Array.from({ length: 10 }, (_, index) => `  if (value === ${String(index)}) return ${String(index + 1)};`).join('\n');

it.each([
  ['a comment', '// why\nexport const one = 1;\n', 'local/no-comments'],
  [
    'a promise nobody waits for',
    'const save = async (): Promise<void> => Promise.resolve();\nexport const run = (): void => {\n  save();\n};\n',
    '@typescript-eslint/no-floating-promises',
  ],
  ['any', 'export const read = (value: any): string => String(value);\n', '@typescript-eslint/no-explicit-any'],
  ['an import without .ts', "export { one } from './one.js';\n", 'no-restricted-imports'],
  ['a lazy import without .ts', "export const load = (): Promise<unknown> => import('./one.js');\n", 'no-restricted-syntax'],
  ['a lazy import with its path in backticks', 'export const load = (): Promise<unknown> => import(`./one.ts`);\n', 'no-restricted-syntax'],
  ['a lazy import of a variable', 'export const load = (path: string): Promise<unknown> => import(path);\n', 'no-restricted-syntax'],
  ['a decorator', 'const log = (): void => undefined;\n\n@log\nexport class Run {}\n', 'no-restricted-syntax'],
  ['five parameters', `export const sum = (${parameters}): number => a + b + c + d + e;\n`, 'max-params'],
  ['eleven ways through a function', `export const pick = (value: number): number => {\n${branches}\n  return 0;\n};\n`, 'complexity'],
  ['SQL built from a value', 'export const find = (id: string): string => `SELECT * FROM runs WHERE id = ${id}`;\n', 'sql/no-unsafe-query'],
  ['eval', 'export const run = (code: string): unknown => eval(code);\n', 'sonarjs/code-eval'],
])(
  'rejects %s',
  async (_, code, rule) => {
    expect(await rulesOf(code)).toContain(rule);
  },
  30_000,
);

it('accepts an import that names the file', async () => {
  const rules = await rulesOf("export { one } from './one.ts';\nexport const load = (): Promise<unknown> => import('./two.ts');\n");
  expect(rules).not.toContain('no-restricted-imports');
  expect(rules).not.toContain('no-restricted-syntax');
}, 30_000);

const SESSIONS = 'src/app/sessionHolds.ts';
const IMPORTS = 'no-restricted-imports';
const SYNTAX = 'no-restricted-syntax';

it.each([
  ['app', "import fs from 'node:fs/promises';\nexport const read = fs.readFile;\n", SESSIONS, IMPORTS],
  ['core', "export { existsSync } from 'node:fs';\n", 'src/core/session.ts', IMPORTS],
  ['the local checks', "import { statSync } from 'fs';\nexport const look = statSync;\n", 'src/features/local-checks/models.ts', IMPORTS],
  ['app', 'export const end = (id: string) => parts.containers.stop(id);\n', SESSIONS, SYNTAX],
  ['app', 'export const end = (id: string) => this.#parts.containers.discard(id);\n', SESSIONS, SYNTAX],
  ['a feature', 'export const end = (id: string) => containers.releaseNetwork(id);\n', 'src/features/analytics/service.ts', SYNTAX],
  ['app', "export const disk = (): Promise<unknown> => import('node:fs');\n", SESSIONS, SYNTAX],
  ['app', 'export const end = (id: string) => portOf().discard(id);\n', SESSIONS, SYNTAX],
  ['app', 'export const end = (id: string) => sessionContainers.stopAll(id);\n', SESSIONS, SYNTAX],
  ['the cleanup', 'export const end = (id: string) => containers.stopAll(id);\n', 'src/app/containerCleanup.ts', SYNTAX],
  ['app', 'const port = executor.containers;\nexport const end = (id: string) => port.stop(id);\n', SESSIONS, SYNTAX],
  ['app', 'export const end = ({ containers: port }: Executor) => port.stop();\n', SESSIONS, SYNTAX],
  ['app', "export { execFile } from 'node:child_process';\n", SESSIONS, IMPORTS],
  ['the files that write logs', "export { spawn } from 'node:child_process';\n", 'src/app/savedLog.ts', IMPORTS],
  ['a feature', "export { spawn } from 'node:child_process';\n", 'src/features/doctor/imageLabel.ts', IMPORTS],
])(
  'keeps the disk, containers and processes out of %s: %s',
  async (_, code, file, rule) => {
    expect(await rulesOf(code, file)).toContain(rule);
  },
  30_000,
);

it.each([
  ["export { readFile } from 'node:fs/promises';\n", 'src/app/savedLog.ts', IMPORTS],
  ["export { statSync } from 'node:fs';\n", 'src/features/doctor/imageLabel.ts', IMPORTS],
  ["export { join } from 'node:path';\n", SESSIONS, IMPORTS],
  ['export const end = (id: string) => containers.stop(id);\n', 'src/app/containers.ts', SYNTAX],
  ['export const look = (id: string) => containers.inspect(id);\n', SESSIONS, SYNTAX],
  ['export const end = (id: string) => containers.stopAll(id);\n', 'src/app/sessionStops.ts', SYNTAX],
  ["export { spawn } from 'node:child_process';\n", 'src/executor/startExecutor.ts', IMPORTS],
])(
  'leaves the disk, containers and processes to the files that need them: %s in %s',
  async (code, file, rule) => {
    expect(await rulesOf(code, file)).not.toContain(rule);
  },
  30_000,
);
