import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadTypeScript, readTsSpecifiers, resolveSpecifier } from '../architecture/imports.mjs';
import { ROOT } from '../architecture/model.mjs';

const BACKEND_SOURCE = 'backend/src/nightdokk';
const BACKEND_TESTS = 'backend/tests/properties';
const PRODUCT_ENTRIES = ['frontend/src/main.tsx', 'frontend/src/prototype/main.tsx'];
const DOMAIN = 'frontend/src/domain/';
const SERVER_SOURCE = 'server/src';
const DOCS = 'docs/development.md#property-tests';

export const isBackendPureLogic = (file) =>
  /^backend\/src\/nightdokk\/(core\/|adapters\/providers\/|features\/[^/]+\/models\.py$)/.test(file) && file.endsWith('.py');

export const isServerPureLogic = (file) =>
  /^server\/src\/(core\/|providers\/|features\/[^/]+\/models\.ts$)/.test(file) && /\.ts$/.test(file) && !/\.(test|d)\.ts$/.test(file);

export function backendTestOf(file) {
  const parts = file.slice(`${BACKEND_SOURCE}/`.length, -'.py'.length).split('/');
  return { module: ['nightdokk', ...parts].join('.'), test: `${BACKEND_TESTS}/test_${parts.join('_')}.py` };
}

export const typeScriptTestOf = (file) => file.replace(/\.tsx?$/, '.property.test.ts');

function readPython(root, files) {
  if (files.length === 0) return {};
  const script = path.join(ROOT, 'scripts/property-tests/read_python.py');
  const absolute = files.map((file) => path.join(root, file));
  const output = execFileSync('uv', ['run', '--frozen', 'python', script, ...absolute], {
    cwd: path.join(ROOT, 'backend'),
    encoding: 'utf-8',
  });
  const facts = JSON.parse(output);
  return Object.fromEntries(files.map((file, index) => [file, facts[absolute[index]]]));
}

function findBackendProblems(root) {
  const source = path.join(root, BACKEND_SOURCE);
  if (!fs.existsSync(source)) return [];
  const modules = fs
    .readdirSync(source, { recursive: true })
    .map((file) => `${BACKEND_SOURCE}/${file.split(path.sep).join('/')}`)
    .filter(isBackendPureLogic)
    .sort();
  const tests = modules.map((file) => backendTestOf(file).test).filter((test) => fs.existsSync(path.join(root, test)));
  const facts = readPython(root, [...modules, ...tests]);
  return modules.flatMap((file) => {
    const { module, test } = backendTestOf(file);
    if (!facts[file].logic || (facts[test]?.property && facts[test].imports.includes(module))) return [];
    return [
      `${file}: pure logic without a property test. In ${test}, import ${module} and state what holds for every input, ` +
        `with Hypothesis's @given or a RuleBasedStateMachine (${DOCS}).`,
    ];
  });
}

function findProductModules(ts, root) {
  const exists = (file) => fs.existsSync(path.join(root, file)) && fs.statSync(path.join(root, file)).isFile();
  const seen = new Set(PRODUCT_ENTRIES.filter(exists));
  for (const file of seen) {
    if (!/\.tsx?$/.test(file)) continue;
    for (const { specifier, typeOnly } of readTsSpecifiers(ts, file, fs.readFileSync(path.join(root, file), 'utf-8'))) {
      const target = typeOnly ? undefined : resolveSpecifier(specifier, file, exists);
      if (target && exists(target)) seen.add(target);
    }
  }
  return [...seen];
}

const CONSTANTS = ['NullKeyword', 'TrueKeyword', 'FalseKeyword'];

const partsOf = (ts, node) => {
  if (ts.isPropertyAccessExpression(node)) return [node.expression];
  if (ts.isPropertyAssignment(node)) return ts.isComputedPropertyName(node.name) ? undefined : [node.initializer];
  if (ts.isTemplateExpression(node)) return node.templateSpans.map((span) => span.expression);
  if (ts.isArrayLiteralExpression(node)) return node.elements;
  if (ts.isObjectLiteralExpression(node)) return node.properties;
  return ts.isPrefixUnaryExpression(node) && ts.isNumericLiteral(node.operand) ? [] : undefined;
};

const isPlain = (ts, node) =>
  ts.isIdentifier(node) ||
  ts.isLiteralExpression(node) ||
  ts.isShorthandPropertyAssignment(node) ||
  CONSTANTS.some((name) => node.kind === ts.SyntaxKind[name]) ||
  !!partsOf(ts, node)?.every((part) => isPlain(ts, part));

const isThisMember = (ts, node) => ts.isPropertyAccessExpression(node) && node.expression.kind === ts.SyntaxKind.ThisKeyword;

const isAssignment = (ts, node) => ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken;

function onlyStores(ts, { expression }) {
  if (ts.isCallExpression(expression)) {
    return expression.expression.kind === ts.SyntaxKind.SuperKeyword && expression.arguments.every((argument) => isPlain(ts, argument));
  }
  return isAssignment(ts, expression) && isThisMember(ts, expression.left) && isPlain(ts, expression.right);
}

const hasPlainDefault = (ts, node) =>
  ts.isOmittedExpression(node) ||
  ((!node.initializer || isPlain(ts, node.initializer)) &&
    (ts.isIdentifier(node.name) || node.name.elements.every((element) => hasPlainDefault(ts, element))));

const isPlainConstructor = (ts, node) =>
  ts.isConstructorDeclaration(node) &&
  node.parameters.every((parameter) => hasPlainDefault(ts, parameter)) &&
  node.body.statements.every((statement) => ts.isExpressionStatement(statement) && onlyStores(ts, statement));

const isFunction = (ts, node) => ts.isFunctionLike(node) && node.body !== undefined && !isPlainConstructor(ts, node);

const isAssertion = (ts, node) =>
  ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'assert';

function contains(ts, file, text, matches) {
  const visit = (node) => matches(ts, node) || ts.forEachChild(node, visit) === true;
  return visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
}

function isPropertyTestOf(ts, file, test, text) {
  const imports = readTsSpecifiers(ts, test, text).filter((found) => !found.typeOnly);
  return (
    imports.some(({ specifier }) => specifier === 'fast-check') &&
    imports.some(({ specifier }) => resolveSpecifier(specifier, test, (candidate) => candidate === file) === file) &&
    contains(ts, test, text, isAssertion)
  );
}

const readIn = (root) => (file) => (fs.existsSync(path.join(root, file)) ? fs.readFileSync(path.join(root, file), 'utf-8') : '');

function findServerProblems(root) {
  const source = path.join(root, SERVER_SOURCE);
  if (!fs.existsSync(source)) return [];
  const ts = loadTypeScript(ROOT);
  const read = readIn(root);
  return fs
    .readdirSync(source, { recursive: true })
    .map((file) => `${SERVER_SOURCE}/${file.split(path.sep).join('/')}`)
    .filter((file) => isServerPureLogic(file) && contains(ts, file, read(file), isFunction))
    .sort()
    .flatMap((file) => {
      const test = typeScriptTestOf(file);
      if (isPropertyTestOf(ts, file, test, read(test))) return [];
      return [
        `${file}: pure logic without a property test. In ${test}, import the module and ` +
          `state what holds for every input, with fc.assert from fast-check (${DOCS}).`,
      ];
    });
}

function findFrontendProblems(root) {
  const ts = loadTypeScript(ROOT);
  const read = readIn(root);
  return findProductModules(ts, root)
    .filter((file) => file.startsWith(DOMAIN) && /\.tsx?$/.test(file) && contains(ts, file, read(file), isFunction))
    .sort()
    .flatMap((file) => {
      const test = typeScriptTestOf(file);
      if (isPropertyTestOf(ts, file, test, read(test))) return [];
      return [
        `${file}: the product imports this logic, and it has no property test. In ${test}, import the module and ` +
          `state what holds for every input, with fc.assert from fast-check (${DOCS}).`,
      ];
    });
}

export const findProblems = (root) => [...findBackendProblems(root), ...findFrontendProblems(root), ...findServerProblems(root)];

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const problems = findProblems(ROOT);
  if (problems.length > 0) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  console.log('Property test check passed: all pure logic of the product has property tests');
}
