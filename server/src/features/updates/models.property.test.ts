import fc from 'fast-check';
import { expect, it } from 'vitest';
import { run } from '../../test/realExecutor.ts';
import { kindsOf } from './models.ts';

const STARTS = ['scripts/run.mjs', 'scripts/site.mjs'];
const MIGRATIONS = 'backend/src/nightdokk/adapters/sqlite/migrations';
const EXAMPLES = {
  'frontend/src/App.tsx': 'page',
  'frontend/index.html': 'page',
  'frontend/package-lock.json': 'packages',
  'backend/uv.lock': 'packages',
  'backend/.python-version': 'packages',
  [`${MIGRATIONS}/001_initial.sql`]: 'migration',
  'backend/src/nightdokk/features/issues/migrations/202612221336_issues.sql': 'migration',
  'backend/src/nightdokk/bootstrap.py': 'code',
  'scripts/updates/command.mjs': 'code',
  'package.json': 'code',
  'containers/Containerfile': 'image',
  'containers/agy/hooks.json': 'image',
  'server/src/database/migrations/001_start.sql': 'code',
};
const NEVER_RUN = [
  'README.md',
  'docs/architecture/package-lock.json',
  '.github/workflows/ci.yml',
  '.claude/skills/unslop/SKILL.md',
  'backend/tests/test_updates.py',
  'backend/models/update_try_model.py',
  'frontend/e2e/page-states.ts',
  'frontend/src/App.test.tsx',
  'frontend/src/test/setup.ts',
  'scripts/supervisor.test.mjs',
  'scripts/run.mjs',
];

const tracked = run(import.meta.dirname, 'git', 'ls-files', '-z', '--full-name', ':/')
  .split('\0')
  .filter(Boolean);
const startScripts = ['scripts/run.mjs'];

it.each(Object.entries(EXAMPLES))('each file of Nightdokk has the kind of what uses it: %s', (path, kind) => {
  expect(tracked).toContain(path);
  expect(kindsOf([path], { startScripts })).toEqual([kind]);
});

it.each(NEVER_RUN)('files that the server never runs have no kind: %s', (path) => {
  expect(tracked).toContain(path);
  expect(kindsOf([path], { startScripts })).toEqual([]);
});

it('a file that no rule knows is code', () => {
  expect(kindsOf(['new/folder/file.xyz'], { startScripts })).toEqual(['code']);
});

it('every SQL file that changes the database is a migration', () => {
  const scripts = tracked.filter((path) => path.startsWith('backend/') && path.endsWith('.sql') && !path.includes('schema.sql'));
  expect(scripts.length).toBeGreaterThan(10);
  expect(scripts.filter((path) => kindsOf([path], { startScripts }).join() !== 'migration')).toEqual([]);
});

it('kinds are listed once and in one order', () => {
  const paths = Object.keys(EXAMPLES).toReversed();
  const all = ['page', 'code', 'migration', 'packages', 'image', 'start_scripts'];
  expect(kindsOf(paths, { startScripts, startsAgain: true })).toEqual(all);
});

const known = fc.constantFrom(...STARTS, 'frontend/src/App.tsx', 'backend/uv.lock', 'containers/Containerfile', 'SPEC.md');
const changes = fc.array(fc.oneof(known, fc.string({ maxLength: 20 })), { maxLength: 8 });

it('more changes never hide a kind', () => {
  const kinds = (paths: string[]) => kindsOf(paths, { startScripts: STARTS });
  fc.assert(
    fc.property(changes, changes, (some, more) => {
      expect(new Set(kinds([...some, ...more]))).toEqual(new Set([...kinds(some), ...kinds(more)]));
      expect(kinds([...some, ...more])).toEqual(kinds([...more, ...some, ...some]));
    }),
  );
});

it('work at the computer is named exactly when it is needed', () => {
  fc.assert(
    fc.property(changes, fc.boolean(), (paths, startsAgain) => {
      const kinds = kindsOf(paths, { startScripts: STARTS, startsAgain });
      expect(kinds.includes('start_scripts')).toBe(startsAgain);
      expect(kinds.includes('image')).toBe(paths.some((path) => path.startsWith('containers/')));
    }),
  );
});
