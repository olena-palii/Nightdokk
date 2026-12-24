import { fileURLToPath } from 'node:url';
import { ESLint, Linter } from 'eslint';
import local from './eslint-no-comments.js';

const lines = (code) =>
  new Linter()
    .verify(code, { plugins: { local }, rules: { 'local/no-comments': 'error' } })
    .filter(({ ruleId }) => ruleId === 'local/no-comments')
    .map(({ line }) => line);

const reported = async (configFile, cwd, filePath, code) => {
  const eslint = new ESLint({ cwd, overrideConfigFile: configFile });
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.filter(({ ruleId }) => ruleId === 'local/no-comments').length;
};

const frontend = fileURLToPath(new URL('.', import.meta.url));
const root = fileURLToPath(new URL('..', import.meta.url));

it('reports line, block, JSDoc and trailing comments', () => {
  expect(lines('// a\n/* b */\n/** c */\nconst d = 1; // e\n')).toEqual([1, 2, 3, 4]);
});

it('keeps tool directives and the shebang', () => {
  const code = [
    '#!/usr/bin/env node',
    '/// <reference types="vite/client" />',
    '// eslint-disable-next-line no-undef -- reason',
    '/* eslint-disable no-undef */',
    '/* eslint-enable no-undef */',
    '// @ts-expect-error reason',
    '/** @galleryOnly */',
    'run();',
  ].join('\n');

  expect(lines(code)).toEqual([]);
});

it('reports prose next to a directive word', () => {
  expect(lines('/** Seed data. @galleryOnly */\n// see eslint-disable\n')).toEqual([1, 2]);
});

it('fails a comment planted in the frontend', async () => {
  expect(await reported(`${frontend}eslint.config.js`, frontend, 'src/main.tsx', '// planted\nexport {};\n')).toBe(1);
}, 30_000);

it('fails a comment planted in the root scripts', async () => {
  expect(await reported(`${root}scripts/eslint.config.mjs`, root, 'scripts/planted.mjs', '// planted\n')).toBe(1);
});
