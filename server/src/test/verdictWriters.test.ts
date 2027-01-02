import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

const SOURCE = path.join(import.meta.dirname, '..');
const WRITER = /\bSET checks_passed\s*=\s*(?:\$\{|\d)|\brecordVerdict\b/i;

it('only the two kinds of checks write a verdict', () => {
  const files = globSync('**/*.ts', { cwd: SOURCE }).filter((file) => !file.endsWith('.test.ts') && !file.startsWith('test'));
  const writers = files.filter((file) => WRITER.test(readFileSync(path.join(SOURCE, file), 'utf8')));
  expect(writers.sort()).toEqual([
    'features/local-checks/localChecks.ts',
    'features/local-checks/repository.ts',
    'features/request-checks/repository.ts',
  ]);
});
