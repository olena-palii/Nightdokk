import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { loadTypeScript } from '../architecture/imports.mjs';
import { ROOT } from '../architecture/model.mjs';
import { compare, findIgnoreComments, isScanned, pairKey, parseAllowList, readClones } from './check.mjs';
import { prepareTs } from './prepare.mjs';

const ts = loadTypeScript(ROOT);
const counter = () => {
  let next = 0;
  return () => ++next;
};

function preparePython(text) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'duplicates-test-'));
  const file = path.join(folder, 'code.py');
  try {
    fs.writeFileSync(file, text);
    execFileSync('uv', ['run', '--frozen', 'python', path.join(ROOT, 'scripts/duplicates/prepare_python.py')], {
      cwd: path.join(ROOT, 'backend'),
      input: JSON.stringify([file]),
      stdio: ['pipe', 'ignore', 'inherit'],
    });
    return fs.readFileSync(file, 'utf-8');
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

test('TypeScript: imports, re-exports and types become spaces, and every line keeps its number', () => {
  const text = [
    'import { a } from "./a";',
    'export { b } from "./b";',
    'export interface Props {',
    '  name: string;',
    '}',
    'type Id = string;',
    'export const one = (value: Id) => {',
    '  return a(value);',
    '};',
    'export { one as uno };',
  ].join('\n');
  const prepared = prepareTs(ts, 'x.ts', text, counter()).split('\n');
  assert.equal(prepared.length, 10);
  assert.deepEqual(
    prepared.slice(0, 6).map((line) => line.trim()),
    ['', '', '', '', '', ''],
  );
  assert.equal(prepared[6], 'export const one = (value: Id) => {');
  assert.match(prepared[8], /^}; "cut\d+"$/);
  assert.match(prepared[9], /^export \{ one as uno \}; "cut\d+"$/, 'a re-export of our own names stays');
});

test('TypeScript: each top-level statement ends with its own cut, also before a trailing comment', () => {
  const text = ['function a() {', '  return 1;', '} // one', 'function b() {', '  return 2;', '}'].join('\n');
  const prepared = prepareTs(ts, 'x.tsx', text, counter()).split('\n');
  const cuts = prepared.join('\n').match(/"cut\d+"/g);
  assert.equal(cuts.length, 2);
  assert.notEqual(cuts[0], cuts[1]);
  assert.match(prepared[2], /^} "cut\d+" \/\/ one$/);
});

test('Python: imports, stub methods and constructors that only store arguments become empty lines', () => {
  const text = [
    'from x import (',
    '    a,',
    ')',
    'import os',
    'class Port:',
    '    @abstractmethod',
    '    def read(self) -> int: ...',
    'class Store:',
    '    def __init__(self, path):',
    '        self.path = path',
    '    def size(self):',
    '        return os.path.getsize(self.path)',
    '',
  ].join('\n');
  const prepared = preparePython(text).split('\n');
  assert.equal(prepared.length, 13);
  assert.deepEqual(prepared.slice(0, 4), ['', '', '', '']);
  assert.deepEqual(prepared.slice(5, 7), ['', '']);
  assert.deepEqual(prepared.slice(8, 10), ['', '']);
  assert.match(prepared[11], /^ {8}return os\.path\.getsize\(self\.path\) "cutpy\d+" "cutpy\d+"$/, 'the method and its class end here');
});

test('Python: a constructor that does more than store its arguments stays', () => {
  const text = ['class Store:', '    def __init__(self, path):', '        self.path = path.strip()', ''].join('\n');
  assert.match(preparePython(text).split('\n')[2], /self\.path = path\.strip\(\)/);
});

test('Python: a string over several lines becomes one string with its hash; one-line strings stay', () => {
  const text = [
    'def query(db):',
    '    return db.execute("""',
    '        SELECT id FROM tasks',
    '    """, ("x",))',
    'def other(db):',
    '    return db.execute(f"""',
    '        SELECT {db.name}',
    '    """)',
    '',
  ].join('\n');
  const prepared = preparePython(text).split('\n');
  assert.equal(prepared.length, 9);
  assert.match(prepared[1], /^ {4}return db\.execute\("s[0-9a-f]{8}", \("x",\)\) "cutpy\d+"$/);
  assert.deepEqual(prepared.slice(2, 4), ['', '']);
  assert.match(prepared[5], /^ {4}return db\.execute\("s[0-9a-f]{8}"\) "cutpy\d+"$/);
  assert.notEqual(prepared[1].match(/"s\w+"/)[0], prepared[5].match(/"s\w+"/)[0]);
});

test('only the code is scanned: no tests, test helpers, mock data, declarations or caches', () => {
  const scanned = [
    'frontend/src/a.ts',
    'frontend/src/b/C.tsx',
    'server/src/core/d.ts',
    'backend/src/nightdokk/x.py',
    'server/src/core/d.test.ts',
    'server/src/test/setup.ts',
    'frontend/src/a.test.ts',
    'frontend/src/C.test.tsx',
    'frontend/src/test/setup.ts',
    'frontend/src/env.d.ts',
    'frontend/src/a.css',
    'frontend/src/mocks/data.ts',
    'backend/tests/test_x.py',
    'backend/src/nightdokk/__pycache__/x.py',
    'scripts/x.mjs',
  ].filter(isScanned);
  assert.deepEqual(scanned, ['frontend/src/a.ts', 'frontend/src/b/C.tsx', 'server/src/core/d.ts', 'backend/src/nightdokk/x.py']);
});

test('jscpd:ignore comments are found with their file and line', () => {
  const files = { 'a.ts': 'const a = 1;\n/* jscpd:ignore-start */\n', 'b.py': 'x = 1\n' };
  assert.deepEqual(
    findIgnoreComments(Object.keys(files), (file) => files[file]),
    ['a.ts:2'],
  );
});

test('clones get repo paths, and a list matching itself a line further on is dropped', () => {
  const fragment = (name, start, end) => ({ name: `/tmp/run/${name}`, start, end });
  const report = {
    duplicates: [
      { firstFile: fragment('frontend/src/a.ts', 1, 10), secondFile: fragment('frontend/src/b.ts', 5, 14), lines: 10 },
      { firstFile: fragment('frontend/src/a.ts', 20, 30), secondFile: fragment('frontend/src/a.ts', 22, 32), lines: 11 },
      { firstFile: fragment('frontend/src/a.ts', 40, 45), secondFile: fragment('frontend/src/a.ts', 50, 55), lines: 6 },
    ],
  };
  const clones = readClones(report, '/tmp/run');
  assert.deepEqual(
    clones.map((clone) => `${clone.first.file}:${clone.first.start} ${clone.second.file}:${clone.second.start}`),
    ['frontend/src/a.ts:1 frontend/src/b.ts:5', 'frontend/src/a.ts:40 frontend/src/a.ts:50'],
  );
});

test('the allow-list needs two files and a reason on each line', () => {
  const { pairs, problems } = parseAllowList(
    ['# a comment', '', 'b.ts | a.ts | both sides of the API must stay apart', 'c.ts | d.ts', 'e.ts | f.ts |  '].join('\n'),
  );
  assert.deepEqual([...pairs], [[pairKey('a.ts', 'b.ts'), 'both sides of the API must stay apart']]);
  assert.deepEqual(
    problems.map((problem) => problem.split(':')[1]),
    ['4', '5'],
  );
});

test('allowed pairs pass in either order, others fail, and an allowed pair without a clone is reported', () => {
  const clone = (first, second) => ({ first: { file: first }, second: { file: second } });
  const allowed = new Map([
    [pairKey('a.ts', 'b.ts'), 'reason'],
    [pairKey('x.ts', 'y.ts'), 'reason'],
  ]);
  const { fresh, unused } = compare([clone('b.ts', 'a.ts'), clone('a.ts', 'c.ts')], allowed);
  assert.deepEqual(fresh, [clone('a.ts', 'c.ts')]);
  assert.deepEqual(unused, [pairKey('x.ts', 'y.ts')]);
});
