import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { findProblems } from './check.mjs';

function plant(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'property-tests-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}

const flagged = (t, files) => findProblems(plant(t, files)).map((problem) => problem.slice(0, problem.indexOf(':')));

const LOGIC = 'def double(value: int) -> int:\n    return value * 2\n';
const PROPERTY = [
  'from hypothesis import given, strategies as st',
  'from nightdokk.core.math import double',
  '@given(st.integers())',
  'def test_even(value: int) -> None:',
  '    assert double(value) % 2 == 0',
  '',
].join('\n');

test('a planted backend module without a property test is rejected in each covered folder', (t) => {
  const files = ['core/math.py', 'adapters/providers/new.py', 'features/stats/models.py'].map((file) => `backend/src/nightdokk/${file}`);
  assert.deepEqual(flagged(t, Object.fromEntries(files.map((file) => [file, LOGIC]))), [...files].sort());
});

test('declarations and code outside the pure folders need no property test', (t) => {
  assert.deepEqual(
    flagged(t, {
      'backend/src/nightdokk/core/ports.py':
        "class Missing(Exception):\n    def __init__(self) -> None:\n        super().__init__('x')\n\n\n" +
        'class Port:\n    def get(self) -> int: ...\n',
      'backend/src/nightdokk/app/service.py': LOGIC,
      'backend/src/nightdokk/features/stats/sqlite.py': LOGIC,
    }),
    [],
  );
});

test('the named test must import the module and hold a property', (t) => {
  const module = { 'backend/src/nightdokk/core/math.py': LOGIC };
  const file = 'backend/tests/properties/test_core_math.py';
  assert.deepEqual(flagged(t, { ...module, [file]: PROPERTY }), []);
  assert.equal(flagged(t, { ...module, [file]: PROPERTY.replace('core.math import', 'core.other import') }).length, 1);
  assert.equal(flagged(t, { ...module, [file]: PROPERTY.replace('@given(st.integers())\n', '') }).length, 1);
});

const DOUBLE = 'export const double = (value: number) => value * 2;\n';
const product = (main) => ({ 'frontend/src/main.tsx': main, 'frontend/src/domain/math.ts': DOUBLE });
const IMPORTED = "import { double } from '@/domain/math';\nconsole.log(double(1));\n";

test('domain logic the product imports, also through another file, needs a property test', (t) => {
  assert.deepEqual(flagged(t, product(IMPORTED)), ['frontend/src/domain/math.ts']);
  assert.deepEqual(flagged(t, { ...product("import './App';\n"), 'frontend/src/App.ts': IMPORTED }), ['frontend/src/domain/math.ts']);
});

test('domain logic of the prototype alone needs a property test, and type-only imports need none', (t) => {
  assert.deepEqual(flagged(t, { ...product(''), 'frontend/src/prototype/main.tsx': IMPORTED }), ['frontend/src/domain/math.ts']);
  assert.deepEqual(flagged(t, product("import type { double } from '@/domain/math';\n")), []);
});

test('the frontend property test must import the module and assert with fast-check', (t) => {
  const file = 'frontend/src/domain/math.property.test.ts';
  const property = "import fc from 'fast-check';\nimport { double } from './math';\nfc.assert(fc.property(fc.nat(), double));\n";
  assert.deepEqual(flagged(t, { ...product(IMPORTED), [file]: property }), []);
  assert.equal(flagged(t, { ...product(IMPORTED), [file]: property.replace('fc.assert', 'fc.check') }).length, 1);
  assert.equal(flagged(t, { ...product(IMPORTED), [file]: property.replace('./math', './other') }).length, 1);
});

test('server logic in each pure folder needs a property test, before anything imports it', (t) => {
  const files = ['core/math.ts', 'providers/claude/new.ts', 'features/stats/models.ts'].map((file) => `server/src/${file}`);
  assert.deepEqual(flagged(t, Object.fromEntries(files.map((file) => [file, DOUBLE]))), [...files].sort());
  const property = "import fc from 'fast-check';\nimport { double } from './math.ts';\nfc.assert(fc.property(fc.nat(), double));\n";
  const module = { 'server/src/core/math.ts': DOUBLE };
  assert.deepEqual(flagged(t, { ...module, 'server/src/core/math.property.test.ts': property }), []);
  assert.equal(flagged(t, { ...module, 'server/src/core/math.property.test.ts': property.replace('fc.assert', 'fc.check') }).length, 1);
});

test('server declarations, error classes and code outside the pure folders need no property test', (t) => {
  const error =
    'export class Missing extends Error {\n  id: string;\n  rest: unknown[];\n  constructor(id: string, cause: Error, kind = "run") {\n    super(`No run ${id}`, { cause });\n    this.id = id;\n    this.rest = [null, -1, true, { at: cause.name }];\n  }\n}\n';
  assert.deepEqual(
    flagged(t, {
      'server/src/core/ports.ts': `${error}export interface Port {\n  get(): number;\n}\n`,
      'server/src/app/service.ts': DOUBLE,
      'server/src/features/stats/service.ts': DOUBLE,
    }),
    [],
  );
});

test('a constructor that decides something is logic, in the frontend and in the server', (t) => {
  const limit = 'export class Limit {\n  constructor(value: number) {\n    if (value < 0) throw new Error("x");\n  }\n}\n';
  const files = {
    'frontend/src/main.tsx': "import './domain/limit';\n",
    'frontend/src/domain/limit.ts': limit,
    'server/src/core/default.ts':
      'export class Default {\n  value: number;\n  constructor({ value = Math.random() }) {\n    this.value = value;\n  }\n}\n',
    'server/src/core/key.ts':
      'export class Key {\n  value: unknown;\n  constructor(key: string) {\n    this.value = { [key || "x"]: 1 };\n  }\n}\n',
    'server/src/core/limit.ts': limit,
    'server/src/core/list.ts':
      'export class List {\n  items: number[];\n  constructor(value: number) {\n    this.items = [value > 9 ? 9 : value];\n  }\n}\n',
    'server/src/core/store.ts':
      'export class Store {\n  value: number;\n  constructor(value: number) {\n    this.value = value > 9 ? 9 : value;\n  }\n}\n',
    'server/src/core/wrong.ts':
      'export class Wrong extends Error {\n  constructor(id: string) {\n    super(`No run ${id.length > 9 ? "x" : id}`);\n  }\n}\n',
  };
  assert.deepEqual(flagged(t, files), [
    'frontend/src/domain/limit.ts',
    'server/src/core/default.ts',
    'server/src/core/key.ts',
    'server/src/core/limit.ts',
    'server/src/core/list.ts',
    'server/src/core/store.ts',
    'server/src/core/wrong.ts',
  ]);
});
