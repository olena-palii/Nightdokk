import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';

const cwd = fileURLToPath(new URL('.', import.meta.url));
const RULES = ['no-restricted-globals', 'no-restricted-properties'];

const reported = async (filePath, code) => {
  const [result] = await new ESLint({ cwd }).lintText(code, { filePath });
  return result.messages.filter(({ ruleId }) => RULES.includes(ruleId)).map(({ line }) => line);
};

const reads = [
  'export const a = window.innerWidth;',
  'export const b = innerHeight;',
  "export const c = window.matchMedia('(max-width: 699px)').matches;",
  'export const { innerWidth: d } = window;',
  'export const e = globalThis.visualViewport;',
  'export const f = window.screen.width;',
].join('\n');

it('rejects every way to read the size of the screen in a component', async () => {
  expect(await reported('src/ui/Popover.tsx', reads)).toEqual([1, 2, 3, 4, 5, 6]);
}, 30_000);

it('lets the file that follows the size read it', async () => {
  expect(await reported('src/ui/useMediaQuery.ts', reads)).toEqual([]);
}, 30_000);

it('still rejects crypto.randomUUID in both', async () => {
  const code = 'export const id = crypto.randomUUID();';
  expect(await reported('src/ui/Popover.tsx', code)).toEqual([1]);
  expect(await reported('src/ui/useMediaQuery.ts', code)).toEqual([1]);
}, 30_000);
