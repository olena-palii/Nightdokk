const RUNNERS = new Set(['it', 'test', 'describe', 'suite']);
const DISABLED = new Set(['xit', 'xtest', 'xdescribe']);
const SKIPPERS = new Set(['skip', 'todo', 'fixme', 'skipIf', 'runIf', 'fail', 'fails']);
const SKIP_OPTIONS = new Set(['skip', 'todo', 'fails']);
const TIMERS = new Set(['timers/promises', 'node:timers/promises']);
const DELAYED = new Set(['setTimeout', 'setInterval']);
const GLOBALS = new Set(['window', 'globalThis', 'global']);
const HOOKS = new Set(['beforeEach', 'beforeAll']);
const LIBRARY_POLLS = new Set(['waitFor', 'waitForElementToBeRemoved']);
const VI_POLLS = new Set(['waitFor', 'waitUntil']);
const RETRIES = new Set(['retry', 'retries']);

const isText = (ts, node) => !!node && (ts.isStringLiteralLike(node) ? node.text.trim() !== '' : ts.isTemplateExpression(node));

const isOff = (ts, node) => node.kind === ts.SyntaxKind.FalseKeyword || (ts.isNumericLiteral(node) && node.text === '0');

function readImports(ts, source) {
  const imports = new Map();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const from = statement.moduleSpecifier.text;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings) continue;
    if (ts.isNamespaceImport(bindings)) imports.set(bindings.name.text, { from, name: '*' });
    else {
      for (const element of bindings.elements) {
        imports.set(element.name.text, { from, name: (element.propertyName ?? element.name).text });
      }
    }
  }
  return imports;
}

function rootOf(ts, node) {
  let current = node;
  while (ts.isPropertyAccessExpression(current) || ts.isCallExpression(current) || ts.isTaggedTemplateExpression(current)) {
    current = ts.isTaggedTemplateExpression(current) ? current.tag : current.expression;
  }
  return ts.isIdentifier(current) ? current.text : '';
}

const originalName = (context, local) => context.imports.get(local)?.name ?? local;

const isRunnerCall = (context, node) =>
  context.ts.isCallExpression(node) && RUNNERS.has(originalName(context, rootOf(context.ts, node.expression)));

function memberOf(context, node) {
  const { ts } = context;
  if (!ts.isPropertyAccessExpression(node) || !ts.isIdentifier(node.expression)) return undefined;
  return { owner: originalName(context, node.expression.text), local: node.expression.text, name: node.name.text };
}

function calleeName(context, { expression }) {
  if (context.ts.isIdentifier(expression)) return expression.text;
  const member = memberOf(context, expression);
  return member && GLOBALS.has(member.owner) ? member.name : '';
}

function delayOf(context, node) {
  const { ts } = context;
  const name = calleeName(context, node);
  const imported = context.imports.get(name);
  if (imported && TIMERS.has(imported.from) && DELAYED.has(imported.name)) return { delay: node.arguments[0] };
  if (DELAYED.has(name)) return { delay: node.arguments[1], fakeable: true };
  if (name === 'sleep') return { delay: node.arguments[0] };
  const waits = ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'waitForTimeout';
  return waits ? { delay: node.arguments[0] } : undefined;
}

function sleeps(context, node, scope) {
  if (!context.ts.isCallExpression(node)) return false;
  const wait = delayOf(context, node);
  if (!wait?.delay || (wait.fakeable && scope.faked)) return false;
  return !isOff(context.ts, wait.delay);
}

const isLibraryPoll = (imported, name) => !!imported?.from.startsWith('@testing-library/') && LIBRARY_POLLS.has(name);

function polls(context, node) {
  const { ts } = context;
  if (ts.isPropertyAccessExpression(node) && node.name.text === 'toPass') return true;
  if (!ts.isCallExpression(node)) return false;
  if (ts.isIdentifier(node.expression)) {
    const imported = context.imports.get(node.expression.text);
    return isLibraryPoll(imported, imported?.name);
  }
  const member = memberOf(context, node.expression);
  if (!member) return false;
  if (member.owner === 'vi') return VI_POLLS.has(member.name);
  if (member.owner === 'expect') return member.name === 'poll';
  return isLibraryPoll(context.imports.get(member.local), member.name);
}

const isLoop = (ts, node) => ts.isIterationStatement(node, false);

function some(ts, node, matches) {
  return matches(node) || ts.forEachChild(node, (child) => some(ts, child, matches) || undefined) === true;
}

const isAssertion = (ts) => (node) => ts.isCallExpression(node) && ['expect', 'assert'].includes(rootOf(ts, node.expression));

const guardsAssertion = (ts) => (node) => ts.isTryStatement(node) && !!node.catchClause && some(ts, node.tryBlock, isAssertion(ts));

const retriesByHand = ({ ts }, node) => isLoop(ts, node) && some(ts, node, guardsAssertion(ts));

const isOption = (ts, node) => ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node);

function isRunnerOption(context, node) {
  const call = node.parent.parent;
  return isRunnerCall(context, call) && call.arguments.includes(node.parent);
}

function isRetryOption(context, node) {
  const { ts } = context;
  if (!isOption(ts, node) || !RETRIES.has(node.name.text)) return false;
  if (node.initializer && isOff(ts, node.initializer)) return false;
  return context.isConfig || isRunnerOption(context, node);
}

function explains(context, node, name, isContext) {
  const { ts } = context;
  const call = node.parent;
  if (!ts.isCallExpression(call) || call.expression !== node) return false;
  const [first, ...rest] = call.arguments;
  if (name === 'todo') return isText(ts, rest[0]) || (isContext && isText(ts, first));
  if (name === 'skipIf' || name === 'runIf') return false;
  if (isContext) return call.arguments.some((argument) => isText(ts, argument));
  return !isText(ts, first) && isText(ts, rest[0]);
}

function testMember(context, node, scope) {
  const { ts } = context;
  if (!ts.isPropertyAccessExpression(node)) return undefined;
  const root = rootOf(ts, node.expression);
  const isContext = scope.contexts.has(root);
  if (!isContext && !RUNNERS.has(originalName(context, root))) return undefined;
  return { name: node.name.text, isContext };
}

function skipsByName(context, node, scope) {
  const { ts } = context;
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
    const local = node.expression.text;
    if (scope.skips.has(local)) return !node.arguments.some((argument) => isText(ts, argument));
    return DISABLED.has(originalName(context, local));
  }
  const member = testMember(context, node, scope);
  return !!member && SKIPPERS.has(member.name) && !explains(context, node, member.name, member.isContext);
}

function isReason(ts, node) {
  if (ts.isParenthesizedExpression(node)) return isReason(ts, node.expression);
  if (ts.isBinaryExpression(node)) {
    return node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && isReason(ts, node.right);
  }
  if (ts.isConditionalExpression(node)) return isReason(ts, node.whenTrue) && isReason(ts, node.whenFalse);
  return isText(ts, node) || isOff(ts, node);
}

function skipsByOption(context, node) {
  const { ts } = context;
  if (!isOption(ts, node) || !SKIP_OPTIONS.has(node.name.text) || !isRunnerOption(context, node)) return false;
  return !node.initializer || !isReason(ts, node.initializer);
}

function focuses(context, node, scope) {
  const { ts } = context;
  if (testMember(context, node, scope)?.name === 'only') return true;
  if (!isOption(ts, node)) return false;
  const off = !!node.initializer && isOff(ts, node.initializer);
  if (node.name.text === 'allowOnly') return context.isConfig && !off;
  return node.name.text === 'only' && !off && isRunnerOption(context, node);
}

function rulesOf(context, node, scope) {
  return [
    (sleeps(context, node, scope) || polls(context, node)) && 'sleep',
    (retriesByHand(context, node) || isRetryOption(context, node)) && 'retry',
    (skipsByName(context, node, scope) || skipsByOption(context, node)) && 'skip',
    focuses(context, node, scope) && 'only',
  ].filter(Boolean);
}

function contextPosition(context, node) {
  const { ts } = context;
  const call = node.parent;
  if (!isRunnerCall(context, call) || !call.arguments.includes(node)) return undefined;
  let table = call.expression;
  if (ts.isCallExpression(table)) table = table.expression;
  else if (ts.isTaggedTemplateExpression(table)) table = table.tag;
  const kind = ts.isPropertyAccessExpression(table) ? table.name.text : '';
  if (kind === 'each') return undefined;
  return kind === 'for' ? 1 : 0;
}

function namesIn(ts, name) {
  if (ts.isIdentifier(name)) return [name.text];
  return name.elements.flatMap((element) => (ts.isBindingElement(element) ? namesIn(ts, element.name) : []));
}

function enter(context, node, scope) {
  const { ts } = context;
  if (!ts.isFunctionLike(node)) return scope;
  const contexts = new Set(scope.contexts);
  const skips = new Set(scope.skips);
  for (const name of node.parameters.flatMap((parameter) => namesIn(ts, parameter.name))) {
    contexts.delete(name);
    skips.delete(name);
  }
  const position = contextPosition(context, node);
  const name = position === undefined ? undefined : node.parameters[position]?.name;
  if (name && ts.isIdentifier(name)) contexts.add(name.text);
  else if (name && ts.isObjectBindingPattern(name)) {
    for (const element of name.elements) {
      if (SKIPPERS.has((element.propertyName ?? element.name).getText())) skips.add(element.name.getText());
    }
  }
  return { ...scope, contexts, skips };
}

function fakesEverything(ts, [options]) {
  if (!options) return true;
  if (!ts.isObjectLiteralExpression(options)) return false;
  return !options.properties.some((property) => ['toFake', 'shouldAdvanceTime'].includes(property.name?.getText()));
}

function timerSwitch(context, node) {
  const { ts } = context;
  if (!ts.isExpressionStatement(node)) return undefined;
  let current = node.expression;
  while (ts.isCallExpression(current) || ts.isPropertyAccessExpression(current)) {
    const member = ts.isCallExpression(current) ? memberOf(context, current.expression) : undefined;
    if (member?.owner === 'vi' && member.name === 'useRealTimers') return false;
    if (member?.owner === 'vi' && member.name === 'useFakeTimers') return fakesEverything(ts, current.arguments);
    current = current.expression;
  }
  return undefined;
}

function fakesInHook(context, statement) {
  const { ts } = context;
  if (!ts.isExpressionStatement(statement) || !ts.isCallExpression(statement.expression)) return false;
  const { expression, arguments: passed } = statement.expression;
  const name = ts.isPropertyAccessExpression(expression) ? expression.name.text : rootOf(ts, expression);
  return HOOKS.has(name) && passed.some((argument) => some(ts, argument, (node) => timerSwitch(context, node) === true));
}

function labelOf(context, node) {
  const { ts } = context;
  if (ts.isFunctionDeclaration(node)) return node.name?.text;
  if (ts.isVariableDeclaration(node) && node.initializer && ts.isFunctionLike(node.initializer)) return node.name.getText();
  if (isRunnerCall(context, node) && isText(ts, node.arguments[0])) {
    const [title] = node.arguments;
    return ts.isStringLiteralLike(title) ? title.text : title.getText().slice(1, -1);
  }
  return undefined;
}

export function findTsViolations(ts, fileName, text, { isConfig = false } = {}) {
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true);
  const context = { ts, isConfig, imports: readImports(ts, source) };
  const found = [];
  const visit = (node, outer) => {
    const label = labelOf(context, node);
    const scope = enter(context, node, label ? { ...outer, places: [...outer.places, label] } : outer);
    for (const rule of rulesOf(context, node, scope)) {
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      found.push({ rule, line, place: scope.places.join(' > ') || '<module>' });
    }
    if (ts.isSourceFile(node) || ts.isBlock(node)) visitInOrder(node.statements, scope);
    else ts.forEachChild(node, (child) => visit(child, scope));
  };
  const visitInOrder = (statements, scope) => {
    let faked = scope.faked || statements.some((statement) => fakesInHook(context, statement));
    for (const statement of statements) {
      visit(statement, { ...scope, faked });
      faked = timerSwitch(context, statement) ?? faked;
    }
  };
  visit(source, { places: [], contexts: new Set(), skips: new Set(), faked: false });
  return found;
}
