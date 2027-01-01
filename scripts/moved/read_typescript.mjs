const TESTS = new Set(['it', 'test']);
const NOT_RUN = new Set(['skip', 'todo', 'fails']);
const METHODS = new Set(['get', 'post', 'put', 'delete', 'patch']);

export const wordsOf = (title) =>
  title
    .toLowerCase()
    .replace(/%[a-z#]|\$[\w.]+/g, ' ')
    .replace(/['’]/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .join(' ');

export const routeOf = (method, path) => `${method.toUpperCase()} ${path.replace(/\{[^}]*\}|:\w+/g, '{}')}`;

function titleOf(ts, node) {
  if (!node) return undefined;
  if (ts.isStringLiteralLike(node)) return node.text;
  return ts.isTemplateExpression(node)
    ? [node.head, ...node.templateSpans.map((span) => span.literal)].map(({ text }) => text).join(' ')
    : undefined;
}

function calleeNames(ts, node) {
  if (ts.isPropertyAccessExpression(node)) return [...calleeNames(ts, node.expression), node.name.text];
  if (ts.isCallExpression(node) || ts.isNewExpression(node)) return calleeNames(ts, node.expression);
  if (ts.isTaggedTemplateExpression(node)) return calleeNames(ts, node.tag);
  return ts.isIdentifier(node) ? [node.text] : [];
}

const nameOf = (node) => (node.name?.text ?? '').replace(/^[#_]+/, '');

const isFunctionName = (ts, node) =>
  (!ts.isVariableDeclaration(node) && !ts.isPropertyDeclaration(node)) || (!!node.initializer && ts.isFunctionLike(node.initializer));

const isFunctionValue = (ts, node) =>
  (ts.isPropertyAssignment(node) || ts.isVariableDeclaration(node)) && !!node.initializer && ts.isFunctionLike(node.initializer);

function collect(ts, node, matches, entersMatch) {
  const found = [];
  const visit = (child) => {
    const isMatch = matches(child);
    if (isMatch) found.push(child);
    if (!isMatch || entersMatch) ts.forEachChild(child, visit);
  };
  ts.forEachChild(node, visit);
  return found;
}

function membersOf(ts, node) {
  if (ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node)) return [...node.members];
  if (ts.isTypeAliasDeclaration(node)) return collect(ts, node, ts.isTypeElement, false);
  const isNamedFunction = (child) => ts.isFunctionDeclaration(child) || ts.isMethodDeclaration(child) || isFunctionValue(ts, child);
  return collect(ts, node, isNamedFunction, true);
}

const isValue = (ts, node) => ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node) || ts.isVariableDeclaration(node);

const readValues = (ts, { name, node }) =>
  ts.isVariableDeclaration(node) || ts.isFunctionDeclaration(node)
    ? collect(ts, node, (child) => isValue(ts, child), true).map((child) => ({ name: `${name}.${nameOf(child)}` }))
    : [];

function readDeclarations(ts, source) {
  const declared = source.statements.flatMap((statement) =>
    ts.isVariableStatement(statement) ? [...statement.declarationList.declarations] : [statement],
  );
  return declared
    .filter((node) => nameOf(node) !== '')
    .flatMap((node) => [
      { name: nameOf(node), node },
      ...membersOf(ts, node).map((member) => ({ name: `${nameOf(node)}.${nameOf(member)}`, node: member })),
    ]);
}

function readRoute(ts, node) {
  if (ts.isObjectLiteralExpression(node)) {
    const textOf = (key) => titleOf(ts, node.properties.find((property) => property.name?.text === key)?.initializer);
    const [method, path] = [textOf('method'), textOf('path')];
    return method && path ? [routeOf(method, path)] : [];
  }
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return [];
  const [method, path] = [node.expression.name.text, titleOf(ts, node.arguments[0])];
  return METHODS.has(method) && path?.startsWith('/') ? [routeOf(method, path)] : [];
}

function isRun(ts, { arguments: passed = [] }) {
  const options = passed.filter(ts.isObjectLiteralExpression).flatMap(({ properties }) => [...properties]);
  return passed.length > 1 && !options.some(({ name }) => NOT_RUN.has(name?.text));
}

export function readTypeScript(ts, file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const declared = readDeclarations(ts, source);
  const functions = declared.filter(({ node }) => isFunctionName(ts, node));
  const namesOf = (found) => new Set(found.map(({ name }) => name));
  const facts = {
    names: namesOf(declared),
    functions: namesOf(functions),
    values: namesOf(declared.flatMap((each) => readValues(ts, each))),
    tests: new Set(),
    routes: new Set(),
    texts: new Set(),
    wired: new Set(),
  };
  const visit = (node) => {
    readRoute(ts, node).forEach((route) => facts.routes.add(route));
    if (ts.isStringLiteralLike(node) || ts.isIdentifier(node) || ts.isTemplateHead(node)) facts.texts.add(node.text);
    if (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) facts.wired.add(node.name.text);
    if (ts.isSpreadElement(node) && ts.isIdentifier(node.expression)) facts.wired.add(node.expression.text);
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      const callee = calleeNames(ts, node);
      if ((TESTS.has(callee[0]) || callee[0] === 'describe') && callee.some((name) => NOT_RUN.has(name))) return;
      if (callee.length > 0) facts.wired.add(callee.at(-1));
      const title = TESTS.has(callee[0]) && isRun(ts, node) ? titleOf(ts, node.arguments?.[0]) : undefined;
      if (title) facts.tests.add(wordsOf(title));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return facts;
}
