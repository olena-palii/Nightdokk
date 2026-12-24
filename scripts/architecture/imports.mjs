import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const TS_FILE = /\.(ts|tsx|mts|js|mjs)$/;
const DECLARATION_FILE = /\.d\.(ts|mts)$/;
const RESOLVE_SUFFIXES = ['', '.ts', '.tsx', '.js', '.mjs', '/index.ts', '/index.tsx'];
const FRONTEND_SOURCE = 'frontend/src';

export const isTsFile = (file) => TS_FILE.test(file) && !DECLARATION_FILE.test(file);

export const loadTypeScript = (root) => createRequire(path.join(root, 'frontend/package.json'))('typescript');

function isTypeOnly(ts, node) {
  if (ts.isImportDeclaration(node)) {
    const clause = node.importClause;
    if (!clause) return false;
    if (clause.isTypeOnly) return true;
    const named = clause.namedBindings;
    return (
      !clause.name &&
      !!named &&
      ts.isNamedImports(named) &&
      named.elements.length > 0 &&
      named.elements.every((element) => element.isTypeOnly)
    );
  }
  if (node.isTypeOnly) return true;
  const named = node.exportClause;
  return !!named && ts.isNamedExports(named) && named.elements.length > 0 && named.elements.every((element) => element.isTypeOnly);
}

export function readTsSpecifiers(ts, fileName, text) {
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true);
  const found = [];
  const add = (node, specifier, typeOnly) =>
    found.push({ specifier, typeOnly, line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1 });
  const visit = (node) => {
    const declaration = ts.isImportDeclaration(node) || ts.isExportDeclaration(node);
    if (declaration && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      add(node, node.moduleSpecifier.text, isTypeOnly(ts, node));
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [argument] = node.arguments;
      if (argument && ts.isStringLiteral(argument)) add(node, argument.text, false);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
      add(node, node.argument.literal.text, true);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

export const packageOf = (specifier) =>
  specifier
    .split('/')
    .slice(0, specifier.startsWith('@') ? 2 : 1)
    .join('/');

export function resolveSpecifier(specifier, fromFile, exists) {
  let base;
  if (specifier.startsWith('@/')) base = `${FRONTEND_SOURCE}/${specifier.slice(2)}`;
  else if (specifier.startsWith('./') || specifier.startsWith('../')) {
    base = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), specifier));
  } else return undefined;
  return RESOLVE_SUFFIXES.map((suffix) => `${base}${suffix}`).find(exists) ?? base;
}

export function readTsImports(root, files) {
  const ts = loadTypeScript(root);
  const exists = (file) => fs.existsSync(path.join(root, file)) && fs.statSync(path.join(root, file)).isFile();
  return files.filter(isTsFile).flatMap((file) =>
    readTsSpecifiers(ts, file, fs.readFileSync(path.join(root, file), 'utf-8')).flatMap((found) => {
      const toFile = resolveSpecifier(found.specifier, file, exists);
      const target = toFile ? { toFile } : { toPackage: packageOf(found.specifier) };
      return [{ file, ...target, line: found.line, specifier: found.specifier, typeOnly: found.typeOnly }];
    }),
  );
}

export function readPythonImports(root) {
  const output = execFileSync('uv', ['run', '--frozen', 'python', path.join(root, 'scripts/architecture/python_imports.py')], {
    cwd: path.join(root, 'backend'),
    encoding: 'utf-8',
    maxBuffer: 32 * 1024 * 1024,
  });
  return JSON.parse(output).map((edge) => ({ ...edge, typeOnly: false }));
}

export const listTrackedFiles = (root) =>
  execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf-8' }).split('\0').filter(Boolean);
