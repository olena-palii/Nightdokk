import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  codeFilesOf,
  findEndpointStorageImports,
  findEslintFolderRules,
  findImportLinterLayerRules,
  findStale,
  FINGERPRINTS_FILE,
  README,
} from './check.mjs';
import { loadTypeScript, readTsSpecifiers, resolveSpecifier } from './imports.mjs';
import { ROOT, VIEWS_FILE } from './model.mjs';
import {
  buildDocSection,
  buildViews,
  CONTAINERS,
  fingerprintOf,
  readDocSection,
  renderTableHtml,
  replaceDocSection,
  SECTION_END,
  SECTION_START,
} from './render.mjs';
import { buildTable } from './rules.mjs';

const ts = loadTypeScript(ROOT);

test('type-only imports and re-exports are told apart from value imports', () => {
  const text = [
    'import { a } from "./a";',
    'import type { B } from "./b";',
    'import { type C, type D } from "./c";',
    'import { type E, f } from "./e";',
    'export type { G } from "./g";',
    'export { h } from "./h";',
    'import "./side.css";',
    'const lazy = () => import("./lazy");',
    'type T = import("./types").T;',
  ].join('\n');
  const found = readTsSpecifiers(ts, 'x.ts', text).map(({ specifier, typeOnly, line }) => `${line} ${specifier} ${typeOnly}`);
  assert.deepEqual(found, [
    '1 ./a false',
    '2 ./b true',
    '3 ./c true',
    '4 ./e false',
    '5 ./g true',
    '6 ./h false',
    '7 ./side.css false',
    '8 ./lazy false',
    '9 ./types true',
  ]);
});

test('the @/ alias and relative paths resolve to repo files; packages do not', () => {
  const exists = (file) => ['frontend/src/ui/Badge.tsx', 'frontend/src/domain/index.ts'].includes(file);
  assert.equal(resolveSpecifier('@/ui/Badge', 'frontend/src/features/a/A.tsx', exists), 'frontend/src/ui/Badge.tsx');
  assert.equal(resolveSpecifier('../../domain', 'frontend/src/features/a/A.tsx', exists), 'frontend/src/domain/index.ts');
  assert.equal(resolveSpecifier('./A.css', 'frontend/src/features/a/A.tsx', exists), 'frontend/src/features/a/A.css');
  assert.equal(
    resolveSpecifier('../core/id.ts', 'server/src/app/a.ts', (file) => file === 'server/src/core/id.ts'),
    'server/src/core/id.ts',
  );
  assert.equal(resolveSpecifier('react', 'frontend/src/features/a/A.tsx', exists), undefined);
});

test('only the source files of the containers count as code the model must own', () => {
  const files = [
    'frontend/src/a.ts',
    'frontend/src/b.d.ts',
    'frontend/e2e/c.ts',
    'server/src/core/h.ts',
    'server/vitest.config.ts',
    'backend/src/nightdokk/d.py',
    'backend/src/repo_checks/g.py',
    'backend/tests/e.py',
    'scripts/f.mjs',
  ];
  assert.deepEqual(codeFilesOf(files), [
    'frontend/src/a.ts',
    'server/src/core/h.ts',
    'backend/src/nightdokk/d.py',
    'backend/src/repo_checks/g.py',
  ]);
});

test("ESLint rules on our own folders and on the model's libraries are found, other rules are not", () => {
  const config = [
    'const noParent = { regex: "(^|/)\\\\.\\\\.(/|$)" };',
    'regex: "^@/(features|mocks)(/|$)",',
    'regex: "^react(-dom)?(/|$)",',
    'regex: "^lodash(/|$)",',
  ].join('\n');
  assert.deepEqual(findEslintFolderRules(config), [2]);
  assert.deepEqual(findEslintFolderRules(config, ['react']), [2, 3]);
});

test('import-linter bans on our layers are found, but not who a ban applies to', () => {
  const config = [
    'source_modules = ["nightdokk.app", "nightdokk.features.*.service"]',
    'forbidden_modules = ["fastapi"]',
    'forbidden_modules = [',
    '    "nightdokk.adapters",',
    '    "sqlite3",',
    ']',
    'forbidden_modules = ["nightdokk.features.*.feature"]',
  ].join('\n');
  assert.deepEqual(findImportLinterLayerRules(config), [4]);
  assert.deepEqual(findImportLinterLayerRules(config, ['fastapi', 'sqlite3']), [2, 4, 5]);
});

const model = {
  units: [
    { id: 'nightdokk.web.a', name: 'a/', description: 'A | part.', tags: [], paths: ['frontend/src/a'], packages: [] },
    {
      id: 'nightdokk.web.b',
      name: 'b/',
      description: 'B part.',
      tags: ['closed'],
      paths: ['frontend/src/b', 'frontend/src/b.css'],
      packages: [],
    },
  ],
  rules: [{ source: 'nightdokk.web.a', target: 'nightdokk.web.b', kind: 'imports', file: 'model.c4', line: 1 }],
  shared: new Set(),
  closed: new Set(['nightdokk.web.b']),
};
model.elementPaths = Object.fromEntries(model.units.map((unit) => [unit.id, unit.paths]));
const tables = CONTAINERS.map((container) => buildTable(model, [], container.id));

test('the README part lists every part with its folders and keeps the text around it', () => {
  const section = buildDocSection(model, tables);
  assert.match(section, /\| 1 \| a\/ \| `frontend\/src\/a` \| A \\\| part\. \|/);
  assert.match(section, /\| 2 \| b\/ `#closed` \| `frontend\/src\/b`<br>`frontend\/src\/b\.css` \| B part\. \|/);
  const page = `# Title\n\n${SECTION_START}\nold\n${SECTION_END}\n\nAfter.\n`;
  const replaced = replaceDocSection(page, section);
  assert.equal(readDocSection(replaced), section);
  assert.match(replaced, /After\.\n$/);
  assert.throws(() => replaceDocSection('# No markers\n', section), /has no/);
});

test('the views draw a rule that no code uses dashed', () => {
  const views = buildViews(model, []);
  assert.match(views, /view rules_web_a \{/);
  assert.match(views, /include nightdokk\.web\.a -> nightdokk\.web\.b with \{\n {6}title 'imports'\n {6}line dashed/);
  assert.match(views, /exclude \* -> \* where kind is uses/);
});

test('stale outputs are listed, and none when everything matches', () => {
  const fingerprints = Object.fromEntries(
    CONTAINERS.map((container, index) => [container.image, fingerprintOf(renderTableHtml(tables[index], container.name))]),
  );
  const files = {
    [FINGERPRINTS_FILE]: JSON.stringify(fingerprints),
    [VIEWS_FILE]: buildViews(model, []),
    [README]: `# A\n${buildDocSection(model, tables)}\n`,
    ...Object.fromEntries(CONTAINERS.map((container) => [`docs/architecture/images/${container.image}`, 'png'])),
  };
  const collected = { model, edges: [], tables };
  assert.deepEqual(
    findStale(collected, (file) => files[file]),
    [],
  );
  const stale = findStale(collected, (file) => (file === VIEWS_FILE || file === FINGERPRINTS_FILE ? undefined : files[file]));
  assert.equal(stale.length, CONTAINERS.length + 1);
  assert.match(stale.join('\n'), /views\.generated\.c4: does not match the model/);
});

test("a part's own view draws a green arrow to a #shared part, and the overview leaves it out", () => {
  const units = [
    { id: 'nightdokk.control.api', name: 'api/', description: 'Endpoints.', tags: [], paths: ['api'], packages: [] },
    { id: 'nightdokk.control.core', name: 'core/', description: 'Models.', tags: ['shared'], paths: ['core'], packages: [] },
  ];
  const sharedModel = { units, rules: [], shared: new Set(['nightdokk.control.core']), closed: new Set() };
  const edges = [{ from: 'nightdokk.control.api', to: 'nightdokk.control.core', typeOnly: false }];
  const views = buildViews(sharedModel, edges);
  assert.match(views, /nightdokk\.control\.api -\[importsShared\]-> nightdokk\.control\.core 'imports \(shared\)'/);
  assert.match(views, /view rules_control_api \{[^}]*include nightdokk\.control\.api -> nightdokk\.control\.core with \{\n {6}line solid/);
  assert.match(views, /view rules_control \{[\s\S]*exclude \* -> \* where kind is importsShared[\s\S]*global style layerTags/);
});

test('imports between modules become titled arrows in the model, and the generated views leave them out', () => {
  const moduleEdges = [
    { from: 'nightdokk.web.a.x', to: 'nightdokk.web.a.y', names: ['Thing', 'Other'] },
    { from: 'nightdokk.web.a.y', to: 'nightdokk.web.a.z', names: [] },
  ];
  const views = buildViews(model, [], moduleEdges);
  assert.match(views, /^model \{[^}]*nightdokk\.web\.a\.x -\[importsModule\]-> nightdokk\.web\.a\.y 'Thing, Other'/m);
  assert.match(views, /nightdokk\.web\.a\.y -\[importsModule\]-> nightdokk\.web\.a\.z 'imports'/);
  assert.match(views, /view rules_web_a \{[^}]*\}[^}]*exclude \* -> \* where kind is importsModule/);
  assert.notEqual(views, buildViews(model, []));
});

test("an exported view is stale when its PNG is missing or LikeC4's hash of it changed", () => {
  const collected = { model: { ...model, viewHashes: { index: 'new-hash' } }, edges: [], tables };
  const files = { [FINGERPRINTS_FILE]: JSON.stringify({ 'view-index.png': 'old-hash' }) };
  const stale = findStale(collected, (file) => files[file]).filter((line) => line.includes('view-index'));
  assert.deepEqual(stale, ['view-index.png: missing', `${FINGERPRINTS_FILE}: view-index.png does not show the current view index`]);
});

test('an endpoint that imports an adapter, a port, or a repository is reported, by module and by name', () => {
  const ports = 'backend/src/nightdokk/core/ports.py';
  const edges = [
    {
      file: 'backend/src/nightdokk/api/nodes.py',
      toFile: ports,
      specifier: 'nightdokk.core.ports',
      line: 4,
      names: ['NodeRepositoryPort', 'VcsError'],
    },
    { file: 'backend/src/nightdokk/api/runs.py', toFile: ports, specifier: 'nightdokk.core.ports', line: 2, names: ['ports'] },
    { file: 'backend/src/nightdokk/api/limits.py', toFile: ports, specifier: 'nightdokk.core.ports', line: 3, names: [] },
    {
      file: 'backend/src/nightdokk/api/projects.py',
      toFile: ports,
      specifier: 'nightdokk.core.ports',
      line: 5,
      names: ['ProjectNotFoundError'],
    },
    {
      file: 'backend/src/nightdokk/api/health.py',
      toFile: 'backend/src/nightdokk/adapters/sqlite/database.py',
      specifier: 'nightdokk.adapters.sqlite.database',
      line: 6,
      names: ['Database'],
    },
    {
      file: 'backend/src/nightdokk/api/sessions.py',
      toFile: 'backend/src/nightdokk/app/sessions.py',
      line: 7,
      names: ['SessionRepositories'],
    },
    {
      file: 'backend/src/nightdokk/features/notes/api.py',
      toFile: 'backend/src/nightdokk/features/notes/ports.py',
      line: 2,
      names: ['NoteRepository'],
    },
    { file: 'backend/src/nightdokk/api/runs.py', toFile: 'backend/src/nightdokk/app/runs.py', line: 5, names: ['RunService'] },
    { file: 'backend/src/nightdokk/app/runs.py', toFile: ports, specifier: 'nightdokk.core.ports', line: 3, names: ['RunRepositoryPort'] },
    { file: 'backend/src/nightdokk/api/routes.py', toPackage: 'starlette.types', line: 3, names: ['Lifespan'] },
  ];
  assert.deepEqual(findEndpointStorageImports(edges), [
    'backend/src/nightdokk/api/nodes.py:4 NodeRepositoryPort',
    'backend/src/nightdokk/api/runs.py:2 ports',
    'backend/src/nightdokk/api/limits.py:3 nightdokk.core.ports',
    'backend/src/nightdokk/api/health.py:6 nightdokk.adapters.sqlite.database',
    'backend/src/nightdokk/api/sessions.py:7 SessionRepositories',
    'backend/src/nightdokk/features/notes/api.py:2 NoteRepository',
  ]);
});
