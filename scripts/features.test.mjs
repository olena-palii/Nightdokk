import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SIDES, checkEndings, checkFeatures, checkFileLengths } from './features.mjs';

const file = (path, text = '') => ({ path, text });
const options = { maxLines: 3, larger: {} };
const uses = (folder) => `import { X } from "@/features/${folder}/X";`;

test('small folders that depend in one direction pass', () => {
  assert.deepEqual(checkFeatures([file('a/A.tsx', uses('b')), file('b/X.tsx')], options), []);
});

test('a file outside a feature folder is rejected', () => {
  assert.match(checkFeatures([file('Loose.tsx')], options)[0], /Loose\.tsx: move it into a feature folder/);
});

test('a folder over the limit is rejected, and tests do not count', () => {
  const files = [file('a/A.tsx', '1\n2\n'), file('a/B.tsx', '1\n2\n'), file('b/B.test.tsx', '1\n2\n3\n4\n5\n')];
  const problems = checkFeatures(files, options);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /a\/: 4 lines, the limit is 3/);
});

test('a larger limit holds until the folder is small enough', () => {
  const larger = { a: 5 };
  assert.deepEqual(checkFeatures([file('a/A.tsx', '1\n2\n3\n4')], { ...options, larger }), []);
  assert.match(checkFeatures([file('a/A.tsx', '1\n2')], { ...options, larger })[0], /delete its larger limit/);
});

test('folders that depend on each other are rejected once, also through a third or a lazy import', () => {
  const files = [
    file('a/A.tsx', uses('b')),
    file('b/X.tsx', 'const C = lazy(() => import("@/features/c/X"));'),
    file('c/X.tsx', `${uses('a')}\n${uses('d')}`),
    file('d/X.tsx'),
  ];
  const problems = checkFeatures(files, options);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /^a, b, c: these folders depend on each other/);
});

const backend = { ...options, side: SIDES.backend };
const imports = (folder) => `from nightdokk.features.${folder}.models import X`;

test('backend folders follow the same rules, and only the package marker may sit outside them', () => {
  const files = [
    file('__init__.py'),
    file('a/service.py', '1\n2\n'),
    file('a/sqlite.py', '1\n2\n'),
    file('a/test_service.py', '1\n2\n3\n4\n'),
    file('b/api.py', `${imports('c')}\n`),
    file('c/models.py', `import nightdokk.features.b.api\n`),
    file('loose.py'),
  ];
  assert.deepEqual(checkFeatures(files, backend), [
    'loose.py: move it into a feature folder',
    'a/: 4 lines, the limit is 3. Move a feature into its own folder',
    'b, c: these folders depend on each other. Move what they share into its own folder',
  ]);
});

test('a source file over the limit is rejected, and tests do not count', () => {
  const long = Array.from({ length: 6 }, (_, i) => `line ${i}`).join('\n');
  const files = [
    { path: 'ui/Long.tsx', text: long },
    { path: 'ui/Long.test.tsx', text: long },
    { path: 'ui/Short.tsx', text: 'line\n' },
  ];
  assert.deepEqual(checkFileLengths(files, { maxLines: 5 }), ['ui/Long.tsx: 6 lines, the limit is 5. Split the file']);
  assert.deepEqual(checkFileLengths([{ path: 'nightdokk/test_x.py', text: long }], { side: SIDES.backend, maxLines: 5 }), []);
});

test('the generated API schema may be longer than other files', () => {
  assert.deepEqual(checkFileLengths([{ path: 'api/schema.ts', text: '1\n2\n3\n' }], { maxLines: 2 }), []);
});

test('server folders find each other through relative imports, and other parts of the server are no features', () => {
  const files = [
    file('a/service.ts', "import { x } from '../b/x.ts';\nimport { id } from '../../core/id.ts';\nimport { y } from './y.ts';\n"),
    file('b/x.ts', "export { z } from '../a/deep/z.ts';\n"),
    file('b/x.test.ts', '1\n2\n3\n4\n'),
    file('c/deep/z.ts', "const load = () => import('../../a/service.ts');\n"),
    file('core/models.ts', "import { x } from '../../features/d/x.ts';\n"),
    file('d/x.ts', "import { y } from '../core/models.ts';\n"),
    file('loose.ts'),
  ];
  assert.deepEqual(checkFeatures(files, { ...options, side: SIDES.server }), [
    'loose.ts: move it into a feature folder',
    'a, b: these folders depend on each other. Move what they share into its own folder',
    'core, d: these folders depend on each other. Move what they share into its own folder',
  ]);
});

test('code of the server with another ending than .ts is rejected', () => {
  assert.deepEqual(
    checkEndings(['app/a.ts', 'database/migrations/001_start.sql', 'app/b.mts', 'app/c.js', 'app/d.tsx']).map(
      (problem) => problem.split(':')[0],
    ),
    ['app/b.mts', 'app/c.js', 'app/d.tsx'],
  );
});
