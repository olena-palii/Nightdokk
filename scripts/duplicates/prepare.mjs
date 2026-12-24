const blank = (text, start, end) => text.slice(0, start) + text.slice(start, end).replace(/[^\n]/g, ' ') + text.slice(end);

const isNamingOnly = (ts, node) =>
  ts.isImportDeclaration(node) ||
  ts.isInterfaceDeclaration(node) ||
  ts.isTypeAliasDeclaration(node) ||
  (ts.isExportDeclaration(node) && !!node.moduleSpecifier);

export function prepareTs(ts, fileName, text, nextCut) {
  const kind = fileName.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, kind);
  const ranges = [];
  const visit = (node) => {
    if (isNamingOnly(ts, node)) ranges.push([node.getStart(source), node.getEnd()]);
    else ts.forEachChild(node, visit);
  };
  visit(source);
  let prepared = text;
  for (const [start, end] of ranges) prepared = blank(prepared, start, end);
  const cuts = source.statements.filter((statement) => !isNamingOnly(ts, statement)).map((statement) => statement.getEnd());
  for (const position of cuts.reverse()) {
    prepared = `${prepared.slice(0, position)} "cut${nextCut()}"${prepared.slice(position)}`;
  }
  return prepared;
}
