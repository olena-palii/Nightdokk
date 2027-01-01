import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ROOT } from '../architecture/model.mjs';
import { findMoved, hashOf } from './find.mjs';

const LOCK = 'backend/src/nightdokk/app/lock.py';
const LOCK_TEST = 'backend/tests/test_lock.py';
const NEW_LOCK = 'server/src/app/lock.ts';
const NEW_TEST = 'server/src/app/lock.test.ts';
const SCHEMA = 'backend/src/nightdokk/adapters/sqlite/schema.sql';
const START = 'server/src/database/migrations/001_start.sql';

const MOVED = {
  [LOCK]: [
    'import logging',
    '_logger = logging.getLogger(__name__)',
    '_MAX_WAIT = 5',
    'type Turn = int',
    'class Lock:',
    '    def __init__(self) -> None:',
    '        self.held = False',
    '    def take_if_free(self) -> bool:',
    '        return True',
    '    def _release(self) -> None: ...',
    'def wait_for_turn() -> None: ...',
    '',
  ].join('\n'),
  [LOCK_TEST]: 'def test_a_lock_that_isnt_free_waits() -> None: ...\n\n\nasync def test_it_ends() -> None: ...\n',
  [NEW_LOCK]: [
    'export const maxWait = 5;',
    'export type Turn = number;',
    'export class Lock {',
    '  takeIfFree(): boolean { return true; }',
    '  #release() {}',
    '}',
    'export const waitForTurn = () => {};',
    '',
  ].join('\n'),
  [NEW_TEST]: "it.each([1, 2])(\"a lock that isn't free waits (%s)\", () => {});\ntest('it ends', () => {});\n",
};

function plant(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moved-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}

function list(t, files, lines) {
  const root = plant(t, files);
  const text = lines.join('\n').replace(/HASH\((.*?)\)/g, (_, file) => `${file} | ${hashOf(root, file)}`);
  fs.mkdirSync(path.join(root, 'server/moved'), { recursive: true });
  fs.writeFileSync(path.join(root, 'server/moved/E1.txt'), `${text}\n`);
  const { entries, problems } = findMoved(root);
  return { problems, open: entries.filter(({ isOpen }) => isOpen).map(({ name }) => name) };
}

const LINES = [`HASH(${LOCK}) | moved to ${NEW_LOCK}`, `HASH(${LOCK_TEST}) | moved to ${NEW_TEST}`];
const replaced = (file, from, to) => {
  assert.ok(MOVED[file].includes(from));
  return { ...MOVED, [file]: MOVED[file].replace(from, to) };
};

test('without a list everything in Python is open, and nothing is wrong', (t) => {
  const { entries, problems } = findMoved(plant(t, MOVED));
  assert.deepEqual(problems, []);
  assert.deepEqual(
    entries.filter(({ isOpen }) => isOpen).map(({ name }) => name),
    [
      '_MAX_WAIT',
      'Turn',
      'Lock',
      'Lock.take_if_free',
      'Lock._release',
      'wait_for_turn',
      'test_a_lock_that_isnt_free_waits',
      'test_it_ends',
    ],
  );
});

test('a file whose names and tests all have a partner is moved', (t) => {
  assert.deepEqual(list(t, MOVED, LINES), { problems: [], open: [] });
});

test('a function, a method or a test without a partner fails the check', (t) => {
  const cases = [
    [NEW_LOCK, 'waitForTurn', 'wait', 'wait_for_turn'],
    [NEW_LOCK, '#release', '#free', 'Lock._release'],
    [NEW_TEST, 'it ends', 'it stops', 'test_it_ends'],
    [NEW_TEST, "'it ends', () => {}", "'it ends'", 'test_it_ends'],
    [NEW_TEST, "'it ends', ", "'it ends', { skip: true }, ", 'test_it_ends'],
    [NEW_TEST, "test('it ends'", "test.skip('it ends'", 'test_it_ends'],
  ];
  for (const [file, from, to, name] of cases) {
    const { problems, open } = list(t, replaced(file, from, to), LINES);
    assert.deepEqual(open, [name]);
    assert.equal(problems.length, 1);
    assert.match(problems[0], new RegExp(`^server/moved/E1\\.txt:[12]: ${name} of \\S+ has no partner$`));
  }
});

test('a method may become a function, but not when two classes have a method of that name', (t) => {
  const asFunction = replaced(NEW_LOCK, '  takeIfFree(): boolean { return true; }\n', '');
  asFunction[NEW_LOCK] += 'export function takeIfFree() {}\n';
  assert.deepEqual(list(t, asFunction, LINES).open, []);
  const second = { ...asFunction, [LOCK]: `${asFunction[LOCK]}class Turns:\n    def take_if_free(self) -> None: ...\n` };
  second[NEW_LOCK] += 'export class Turns {}\n';
  assert.deepEqual(list(t, second, LINES).open, ['Lock.take_if_free', 'Turns.take_if_free']);
});

test('a constant and a function with the same spelling need a partner each', (t) => {
  const source = 'backend/src/nightdokk/core/hosts.py';
  const target = 'server/src/core/hosts.ts';
  const python = 'ALL_HOSTS = 1\ndef all_hosts() -> None: ...\nclass Claude:\n    ai_host = 1\n';
  const open = (typescript) =>
    list(t, { [source]: python, [target]: `class Claude { aiHost = 1 }\n${typescript}\n` }, [`HASH(${source}) | moved to ${target}`]).open;
  assert.deepEqual(open('const ALL_HOSTS = 1;\nfunction allHosts() {}'), []);
  assert.deepEqual(open('function allHosts() {}'), ['ALL_HOSTS']);
  assert.deepEqual(open('const allHosts = 1;'), ['ALL_HOSTS', 'all_hosts']);
  assert.deepEqual(
    open('const ALL_HOSTS = 1;\nconst allHosts = () => {};\n').concat(
      list(t, { [source]: python, [target]: 'class Claude {}' }, [`HASH(${source}) | moved to ${target}`]).open,
    ),
    ['ALL_HOSTS', 'all_hosts', 'Claude.ai_host'],
  );
});

test('a constant of a class may become a value of an object or a factory, and a method may not', (t) => {
  const source = 'backend/src/nightdokk/adapters/claude.py';
  const target = 'server/src/providers/claude.ts';
  const python = 'class Claude:\n    api_hosts = 1\n    def run(self) -> None: ...\n';
  const open = (typescript, name) =>
    list(t, { [source]: python, [target]: typescript }, [`HASH(${source}) | moved to ${target}`, `  Claude | moved to ${target} ${name}`])
      .open;
  assert.deepEqual(open('const claude = { apiHosts: 1, run() {} };', 'claude'), []);
  assert.deepEqual(open('function createClaude() { const apiHosts = 1; return { apiHosts, run: () => {} }; }', 'createClaude'), []);
  assert.deepEqual(open('const claude = { run: 1 };', 'claude'), ['Claude.api_hosts', 'Claude.run']);
});

test('a target that does not exist fails the check', (t) => {
  const missing = list(t, MOVED, [`HASH(${LOCK}) | moved to server/src/app/locks.ts`]);
  assert.deepEqual(missing.problems, ['server/moved/E1.txt:1: there is no file server/src/app/locks.ts']);
  const name = list(t, MOVED, [LINES[0], `  wait_for_turn | moved to ${NEW_LOCK} Lock.wait`]);
  assert.match(name.problems.join('\n'), /^server\/moved\/E1\.txt:1: wait_for_turn of \S+ has no partner$/);
  const inText = list(t, MOVED, [LINES[0], '  wait_for_turn | replaced by the lock of server/src/app/gone.ts.']);
  assert.deepEqual(inText.problems, ['server/moved/E1.txt:2: there is no file server/src/app/gone.ts']);
});

test('a Python file that changed after its move is open again', (t) => {
  const { problems, open } = list(t, MOVED, [`${LOCK} | 000000000000 | moved to ${NEW_LOCK}`, LINES[1]]);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /^server\/moved\/E1\.txt:1: \S+ is not the file that was moved \(000000000000\)\. .* write [0-9a-f]{12}$/);
  assert.equal(open.length, 6);
});

test('left out needs a reason, and then covers the members of a class', (t) => {
  const files = replaced(NEW_LOCK, 'class Lock', 'class Other');
  for (const reason of ['left out', 'left out, because', 'left out, because ...', 'replaced by', 'gone']) {
    const { problems, open } = list(t, files, [LINES[0], `  Lock | ${reason}`, LINES[1]]);
    assert.match(problems[0], /^server\/moved\/E1\.txt:2: write /);
    assert.equal(open.length, 6);
  }
  assert.deepEqual(list(t, files, [LINES[0], '  Lock | left out, because one process needs no lock', LINES[1]]), {
    problems: [],
    open: [],
  });
});

test('a class with a new name or without a partner still needs a partner for each method', (t) => {
  const files = replaced(NEW_LOCK, 'class Lock', 'class Turns');
  assert.deepEqual(list(t, files, [LINES[0], `  Lock | moved to ${NEW_LOCK} Turns`, LINES[1]]).open, []);
  assert.deepEqual(list(t, files, [LINES[0], '  Lock | replaced by functions', LINES[1]]).open, ['Lock.take_if_free', 'Lock._release']);
});

test('a file moved in parts leaves open what nobody names', (t) => {
  const { problems, open } = list(t, MOVED, [`HASH(${LOCK}) | parts moved to ${NEW_LOCK}`, '  Lock', '  Turn', LINES[1]]);
  assert.deepEqual(problems, []);
  assert.deepEqual(open, ['_MAX_WAIT', 'wait_for_turn']);
});

test('a line about a name or a file that Python does not have fails the check', (t) => {
  const { problems } = list(t, MOVED, [LINES[0], '  wait_for_turns', 'backend/src/nightdokk/app/gone.py | stays']);
  assert.match(problems[0], /^server\/moved\/E1\.txt:2: \S+ has no wait_for_turns$/);
  assert.match(problems[1], /^server\/moved\/E1\.txt:3: there is no Python file/);
});

test('a file that stays is done, also after a change', (t) => {
  assert.deepEqual(list(t, MOVED, [`${LOCK} | stays`, LINES[1]]), { problems: [], open: [] });
});

test('routes, settings and background jobs need a partner', (t) => {
  const source = 'backend/src/nightdokk/start.py';
  const target = 'server/src/start/start.ts';
  const python = [
    'def _inner():',
    '    router = APIRouter()',
    "    @router.post('/{run_id}/cancel')",
    '    def cancel(): ...',
    'def build():',
    "    router = APIRouter(prefix='/api/runs')",
    '    router.include_router(_inner())',
    "    @router.get('')",
    '    def runs(): ...',
    "    limit = os.environ.get('NIGHTDOKK_LIMIT')",
    '    Jobs(keep_database=retention.run)',
    '    beside = (KeepAwake(),)',
    '',
  ].join('\n');
  const names = 'function inner() {}\nfunction build() {\n';
  const rest = [
    "createRoute({ method: 'post', path: '/api/runs/{runId}/cancel' });",
    "app.get('/api/runs', list);",
    'const limit = process.env.NIGHTDOKK_LIMIT;',
    'run({ keepDatabase: retention.run }, [new KeepAwake()]);',
  ];
  const line = [`HASH(${source}) | moved to ${target}`, '  job KeepAwake', '  job keep_database'];
  const open = (lines) => list(t, { [source]: python, [target]: `${names}${lines.join('\n')}\n}\n` }, line).open;
  assert.deepEqual(open(rest), []);
  const withoutLines = list(t, { [source]: python, [target]: `${names}${rest.join('\n')}\n}\n` }, line.slice(0, 1));
  assert.deepEqual(withoutLines.open, ['job KeepAwake', 'job keep_database']);
  assert.deepEqual(open([]), ['POST /api/runs/{run_id}/cancel', 'GET /api/runs', 'NIGHTDOKK_LIMIT', 'job KeepAwake', 'job keep_database']);
});

test('tables, columns, checks, indexes and the rows of a new database need a partner', (t) => {
  const table = 'CREATE TABLE settings (id INTEGER PRIMARY KEY CHECK (id IN (1)), backup INTEGER UNIQUE);\n';
  const index = 'CREATE INDEX by_backup ON settings (backup);\n';
  const row = 'INSERT INTO settings VALUES (1, 1);\n';
  const python = { [SCHEMA]: table + index, 'backend/src/nightdokk/features/settings/migrations/1_settings.sql': table + index + row };
  const open = (start) => list(t, { ...python, [START]: start }, [`HASH(${SCHEMA}) | moved to ${START}`]).open;
  assert.deepEqual(open(table + index + row), []);
  assert.deepEqual(open(table.replace(' CHECK (id IN (1))', '').replace(' UNIQUE', '').replace('backup', 'copies')), [
    'settings.backup',
    'settings UNIQUE (backup)',
    'settings CHECK (id IN (1))',
    'settings index by_backup',
    'settings starts with {"id": 1, "backup": 1}',
  ]);
});

test('the routes found in Python are those of the API description', () => {
  const schema = fs.readFileSync(path.join(ROOT, 'frontend/src/api/schema.ts'), 'utf-8');
  const paths = schema.slice(0, schema.indexOf('export interface components')).split(/^ {2}'(?=\/)/m);
  const described = paths
    .slice(1)
    .flatMap((text) =>
      [...text.matchAll(/^ {4}(get|put|post|delete|patch): /gm)].map(
        ([, method]) => `${method.toUpperCase()} ${text.slice(0, text.indexOf("'"))}`,
      ),
    );
  const found = findMoved(ROOT).entries.filter(({ kind }) => kind === 'route');
  assert.ok(described.length > 0);
  assert.deepEqual(found.map(({ name }) => name).sort(), described.sort());
});
