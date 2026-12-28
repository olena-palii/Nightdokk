import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bySource, covers, layerOf } from './model.mjs';
import { elementOf } from './paths.mjs';
import {
  buildTable,
  findDescriptionProblems,
  findForbidden,
  findModuleFileProblems,
  findRulesToClosed,
  findUnmapped,
  findUnmappedTargets,
  findUnusedRules,
  isAllowed,
  toModuleEdges,
  toUnitEdges,
} from './rules.mjs';

const unit = (id, paths, tags = []) => ({ id, name: id.split('.').at(-1), description: 'Holds code.', tags, paths, packages: [] });
const rule = (source, target, kind = 'imports') => ({ source, target, kind, file: 'model.c4', line: 1 });

function makeModel({ rules = [], shared = [], closed = ['a.w.tests'] } = {}) {
  const units = [
    unit('a.w.shell', ['src/prototype']),
    unit('a.w.shell.store', ['src/prototype/store.tsx']),
    unit('a.w.features', ['src/features']),
    unit('a.w.mocks', ['src/mocks']),
    unit('a.w.domain', ['src/domain']),
    unit('a.w.tests', ['src/**/*.test.ts'], ['closed']),
  ];
  return {
    units,
    rules,
    elementPaths: Object.fromEntries(units.map((item) => [item.id, item.paths])),
    shared: new Set(shared),
    closed: new Set(closed),
  };
}

test('a file belongs to the part whose path names it most closely', () => {
  const { elementPaths } = makeModel();
  assert.equal(elementOf('src/prototype/Shell.tsx', elementPaths), 'a.w.shell');
  assert.equal(elementOf('src/prototype/store.tsx', elementPaths), 'a.w.shell.store');
  assert.equal(elementOf('src/features/board/Board.tsx', elementPaths), 'a.w.features');
  assert.equal(elementOf('src/other/Thing.tsx', elementPaths), undefined);
});

test('a ** path wins over folders, and * matches one name only', () => {
  const { elementPaths } = makeModel();
  assert.equal(elementOf('src/features/board/Board.test.ts', elementPaths), 'a.w.tests');
  const features = { service: ['app/features/*/service.py'], app: ['app'] };
  assert.equal(elementOf('app/features/analytics/service.py', features), 'service');
  assert.equal(elementOf('app/features/analytics/deep/service.py', features), 'app');
});

test('a module belongs to the layer around it, and imports inside a layer are free', () => {
  const model = makeModel();
  const units = new Set(model.units.map((item) => item.id));
  assert.equal(layerOf('a.w.shell.store', units), 'a.w.shell');
  assert.equal(layerOf('a.w.features', units), 'a.w.features');
  assert.equal(isAllowed(model, 'a.w.shell.store', 'a.w.shell'), true);
});

test('a rule to a module allows that module only, and a rule from a layer covers its modules', () => {
  const model = makeModel({ rules: [rule('a.w.features', 'a.w.shell.store'), rule('a.w.shell', 'a.w.mocks')] });
  assert.equal(isAllowed(model, 'a.w.features', 'a.w.shell.store'), true);
  assert.equal(isAllowed(model, 'a.w.features', 'a.w.shell'), false);
  assert.equal(isAllowed(model, 'a.w.shell.store', 'a.w.mocks'), true);
  assert.equal(isAllowed(model, 'a.w.mocks', 'a.w.shell'), false);
});

test('an importsTypes rule allows type-only imports alone', () => {
  const typesRule = rule('a.w.mocks', 'a.w.features', 'importsTypes');
  assert.equal(covers(typesRule, { from: 'a.w.mocks', to: 'a.w.features', typeOnly: true }), true);
  assert.equal(covers(typesRule, { from: 'a.w.mocks', to: 'a.w.features', typeOnly: false }), false);
});

test('#shared needs no rule, and #closed refuses even a rule', () => {
  const model = makeModel({ rules: [rule('a.w.features', 'a.w.tests')], shared: ['a.w.domain'] });
  assert.equal(isAllowed(model, 'a.w.mocks', 'a.w.domain'), true);
  assert.equal(isAllowed(model, 'a.w.features', 'a.w.tests'), false);
  assert.deepEqual(
    findRulesToClosed(model).map(({ target }) => target),
    ['a.w.tests'],
  );
});

test('forbidden imports keep their file, line and specifier', () => {
  const model = makeModel({ rules: [rule('a.w.features', 'a.w.domain')] });
  const imports = [
    { file: 'src/features/a/A.tsx', toFile: 'src/domain/x.ts', line: 1, specifier: '@/domain/x', typeOnly: false },
    { file: 'src/domain/x.ts', toFile: 'src/mocks/data.ts', line: 4, specifier: '@/mocks/data', typeOnly: false },
  ];
  const forbidden = findForbidden(model, toUnitEdges(imports, model.elementPaths));
  assert.deepEqual(
    forbidden.map(({ file, line, from, to }) => ({ file, line, from, to })),
    [{ file: 'src/domain/x.ts', line: 4, from: 'a.w.domain', to: 'a.w.mocks' }],
  );
});

test('the table numbers modules after their layer and marks each cell', () => {
  const model = makeModel({
    rules: [rule('a.w.features', 'a.w.shell.store'), rule('a.w.mocks', 'a.w.features', 'importsTypes'), rule('a.w.shell', 'a.w.domain')],
  });
  const edges = [
    { from: 'a.w.mocks', to: 'a.w.features', typeOnly: true },
    { from: 'a.w.features', to: 'a.w.shell.store', typeOnly: false },
  ];
  const table = buildTable(model, edges, 'a.w');
  assert.deepEqual(
    table.rows.map(({ number, name }) => `${number} ${name}`),
    ['1 shell', '1.1 store', '2 features', '3 mocks', '4 domain', '5 tests'],
  );
  const cell = (row, column) => table.cells[table.rows.findIndex(({ id }) => id === row)][table.rows.findIndex(({ id }) => id === column)];
  assert.equal(cell('a.w.shell', 'a.w.shell.store'), 'self');
  assert.equal(cell('a.w.features', 'a.w.shell.store'), 'used');
  assert.equal(cell('a.w.features', 'a.w.shell'), 'forbidden');
  assert.equal(cell('a.w.mocks', 'a.w.features'), 'types');
  assert.equal(cell('a.w.shell', 'a.w.domain'), 'unused');
  assert.deepEqual(
    findUnusedRules(model, edges).map(({ source, target }) => `${source} -> ${target}`),
    ['a.w.shell -> a.w.domain'],
  );
});

test('files and import targets that no part owns are reported', () => {
  const { elementPaths } = makeModel();
  assert.deepEqual(findUnmapped(['src/domain/a.ts', 'src/loose.ts'], elementPaths), ['src/loose.ts']);
  const imports = [{ file: 'src/domain/a.ts', toFile: 'src/index.css', line: 2, specifier: './index.css' }];
  assert.equal(findUnmappedTargets(imports, elementPaths).length, 1);
});

test('a part needs a description of 1 to 120 characters', () => {
  const problems = findDescriptionProblems([
    { ...unit('a.w.a', ['a']), description: ' ' },
    { ...unit('a.w.b', ['b']), description: 'x'.repeat(121) },
    unit('a.w.c', ['c']),
  ]);
  assert.deepEqual(problems, ['a.w.a: no description', 'a.w.b: description has 121 characters, at most 120 are allowed']);
});

test('a library is a column after the code parts, and imports of its packages need a rule', () => {
  const model = makeModel({ rules: [rule('a.w.features', 'a.w.react')] });
  model.units.push({ ...unit('a.w.react', []), packages: ['react', 'react-dom'] });
  model.packageOwners = { react: 'a.w.react', 'react-dom': 'a.w.react' };
  const imports = [
    { file: 'src/features/a/A.tsx', toPackage: 'react', line: 1, specifier: 'react', typeOnly: false },
    { file: 'src/domain/x.ts', toPackage: 'react-dom', line: 2, specifier: 'react-dom/client', typeOnly: false },
    { file: 'src/domain/x.ts', toPackage: 'zod', line: 3, specifier: 'zod', typeOnly: false },
  ];
  const edges = toUnitEdges(imports, model.elementPaths, model.packageOwners);
  assert.deepEqual(
    edges.map(({ from, to }) => `${from} -> ${to}`),
    ['a.w.features -> a.w.react', 'a.w.domain -> a.w.react'],
  );
  assert.deepEqual(
    findForbidden(model, edges).map(({ line }) => line),
    [2],
  );
  const table = buildTable(model, edges, 'a.w');
  assert.equal(
    table.rows.some(({ id }) => id === 'a.w.react'),
    false,
  );
  assert.deepEqual(table.columns.at(-1), { id: 'a.w.react', number: '6', name: 'react', tags: [], isModule: false, isLibrary: true });
  assert.equal(table.cells[table.rows.findIndex(({ id }) => id === 'a.w.features')].at(-1), 'used');
});

const appModel = () => ({
  units: [unit('a.c.services', ['app'])],
  modules: [
    { id: 'a.c.services.sessions', file: 'app/sessions.py', parent: 'a.c.services' },
    { id: 'a.c.services.limits', file: 'app/limits.py', parent: 'a.c.services' },
    { id: 'a.c.services.retention', file: 'app/retention.py', parent: 'a.c.services' },
  ],
});

test('imports between modules that name their file become one edge per pair, with the names imported', () => {
  const imports = [
    { file: 'app/retention.py', toFile: 'app/sessions.py', line: 3, names: ['SessionHost'] },
    { file: 'app/limits.py', toFile: 'app/sessions.py', line: 2, names: ['SessionService'] },
    { file: 'app/limits.py', toFile: 'app/sessions.py', line: 9, names: ['SessionService', 'Clone'] },
    { file: 'app/limits.py', toFile: 'core/ports.py', line: 4, names: ['ClockPort'] },
    { file: 'app/limits.py', toPackage: 'uuid', line: 5, names: ['UUID'] },
  ];
  assert.deepEqual(toModuleEdges(imports, appModel().modules), [
    { from: 'a.c.services.limits', to: 'a.c.services.sessions', names: ['SessionService', 'Clone'] },
    { from: 'a.c.services.retention', to: 'a.c.services.sessions', names: ['SessionHost'] },
  ]);
});

test('a file in a layer whose modules name their files needs a module, and a named file must exist', () => {
  const files = ['app/__init__.py', 'app/sessions.py', 'app/limits.py', 'app/new_thing.py', 'app/sub/deep.py', 'core/ports.py'];
  assert.deepEqual(findModuleFileProblems(appModel(), files), [
    'a.c.services.retention: app/retention.py does not exist',
    'app/new_thing.py: no module in the model names this file',
  ]);
});

test('rules keep the order of the model file, wherever that file was read from', () => {
  const rule = (file, line) => ({ file, line });
  const read = [rule('docs/architecture/model.c4', 12), rule('docs/architecture/spec.c4', 1), rule('../../tmp/copy/model.c4', 3)];
  assert.deepEqual(
    read.sort(bySource).map(({ line }) => line),
    [3, 12, 1],
  );
});
