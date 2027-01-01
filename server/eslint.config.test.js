import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { expect, it } from 'vitest';

const cwd = fileURLToPath(new URL('.', import.meta.url));
const parserOptions = { projectService: { allowDefaultProject: ['planted.ts'] } };
const eslint = new ESLint({ cwd, overrideConfig: { languageOptions: { parserOptions } } });

const rulesOf = async (code) => {
  const [result] = await eslint.lintText(code, { filePath: 'planted.ts' });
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
