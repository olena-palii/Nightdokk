import { containerOf, covers, layerOf } from './model.mjs';
import { elementOf, isWithin } from './paths.mjs';

export const MAX_DESCRIPTION = 120;

export function toUnitEdges(fileImports, elementPaths, packageOwners = {}) {
  return fileImports.flatMap((edge) => {
    const from = elementOf(edge.file, elementPaths);
    const to = edge.toFile ? elementOf(edge.toFile, elementPaths) : packageOwners[edge.toPackage];
    return from && to ? [{ ...edge, from, to }] : [];
  });
}

const unitSet = (model) => new Set(model.units.map((unit) => unit.id));
const isTagged = (set, unit) => [...set].some((element) => isWithin(unit, element));

export function isAllowed(model, from, to, typeOnly = false) {
  const units = unitSet(model);
  if (layerOf(from, units) === layerOf(to, units)) return true;
  if (isTagged(model.closed, to) && !isTagged(model.closed, from)) return false;
  if (isTagged(model.shared, to)) return true;
  return model.rules.some((rule) => covers(rule, { from, to, typeOnly }));
}

export const findForbidden = (model, edges) => edges.filter((edge) => !isAllowed(model, edge.from, edge.to, edge.typeOnly));

export const findRulesToClosed = (model) =>
  model.rules.filter((rule) => isTagged(model.closed, rule.target) && !isTagged(model.closed, rule.source));

export const findDescriptionProblems = (units) =>
  units.flatMap((unit) => {
    const length = unit.description.trim().length;
    if (length === 0) return [`${unit.id}: no description`];
    return length > MAX_DESCRIPTION ? [`${unit.id}: description has ${length} characters, at most ${MAX_DESCRIPTION} are allowed`] : [];
  });

export const findUnmapped = (files, elementPaths) => files.filter((file) => !elementOf(file, elementPaths));

export const findUnmappedTargets = (fileImports, elementPaths) =>
  fileImports.filter((edge) => edge.toFile && elementOf(edge.file, elementPaths) && !elementOf(edge.toFile, elementPaths));

export const isUsed = (model, edges, from, to, typeOnly) => {
  const units = unitSet(model);
  return edges.some(
    (edge) =>
      layerOf(edge.from, units) !== layerOf(edge.to, units) &&
      isWithin(edge.from, from) &&
      isWithin(edge.to, to) &&
      (!typeOnly || edge.typeOnly),
  );
};

export function cellKind(model, edges, row, column) {
  const units = unitSet(model);
  if (layerOf(row, units) === layerOf(column, units)) return 'self';
  if (isAllowed(model, row, column, false)) return isUsed(model, edges, row, column, false) ? 'used' : 'unused';
  if (isAllowed(model, row, column, true)) return isUsed(model, edges, row, column, true) ? 'types' : 'typesUnused';
  return 'forbidden';
}

export function buildTable(model, edges, container) {
  const units = unitSet(model);
  const inContainer = model.units.filter((unit) => containerOf(unit.id) === container);
  const code = inContainer.filter((unit) => unit.paths.length > 0);
  const layers = code.filter((unit) => layerOf(unit.id, units) === unit.id);
  const rows = layers.flatMap((layer, layerIndex) => {
    const number = `${layerIndex + 1}`;
    const modules = code.filter((unit) => unit.id !== layer.id && layerOf(unit.id, units) === layer.id);
    return [
      { id: layer.id, number, name: layer.name, tags: layer.tags, isModule: false },
      ...modules.map((module, moduleIndex) => ({
        id: module.id,
        number: `${number}.${moduleIndex + 1}`,
        name: module.name,
        tags: module.tags,
        isModule: true,
      })),
    ];
  });
  const libraries = inContainer
    .filter((unit) => unit.packages.length > 0)
    .map((library, index) => ({
      id: library.id,
      number: `${layers.length + index + 1}`,
      name: library.name,
      tags: library.tags,
      isModule: false,
      isLibrary: true,
    }));
  const columns = [...rows, ...libraries];
  const cells = rows.map((row) => columns.map((column) => cellKind(model, edges, row.id, column.id)));
  return { container, rows, columns, cells };
}

export const findUnusedRules = (model, edges) =>
  model.rules.filter((rule) => !isUsed(model, edges, rule.source, rule.target, rule.kind === 'importsTypes'));

export function sharedTargetsOf(model, unit) {
  const units = unitSet(model);
  if (model.units.find(({ id }) => id === unit)?.packages.length) return [];
  return [...model.shared].filter(
    (target) =>
      containerOf(target) === containerOf(unit) &&
      layerOf(target, units) !== layerOf(unit, units) &&
      !model.rules.some((rule) => rule.source === unit && rule.target === target),
  );
}

export function toModuleEdges(fileImports, modules) {
  const moduleOf = new Map(modules.map((module) => [module.file, module.id]));
  const order = new Map(modules.map((module, index) => [module.id, index]));
  const byPair = new Map();
  for (const edge of fileImports) {
    const from = moduleOf.get(edge.file);
    const to = edge.toFile && moduleOf.get(edge.toFile);
    if (!from || !to || from === to) continue;
    const key = `${from} ${to}`;
    const pair = byPair.get(key) ?? { from, to, names: [] };
    for (const name of edge.names ?? []) if (!pair.names.includes(name)) pair.names.push(name);
    byPair.set(key, pair);
  }
  return [...byPair.values()].sort((a, b) => order.get(a.from) - order.get(b.from) || order.get(a.to) - order.get(b.to));
}

export function findModuleFileProblems(model, files) {
  const tracked = new Set(files);
  const named = new Set(model.modules.map((module) => module.file));
  const missing = model.modules
    .filter((module) => !tracked.has(module.file))
    .map((module) => `${module.id}: ${module.file} does not exist`);
  const parents = new Set(model.modules.map((module) => module.parent));
  const folders = model.units.filter((unit) => parents.has(unit.id)).flatMap((unit) => unit.paths);
  const unnamed = files
    .filter((file) => folders.some((folder) => file.slice(0, file.lastIndexOf('/')) === folder))
    .filter((file) => !file.endsWith('/__init__.py') && !named.has(file))
    .map((file) => `${file}: no module in the model names this file`);
  return [...missing, ...unnamed];
}
