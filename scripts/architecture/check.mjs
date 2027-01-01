import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isTsFile, listTrackedFiles, readPythonImports, readTsImports } from './imports.mjs';
import { loadModel, MODEL_DIR, ROOT, VIEWS_FILE } from './model.mjs';
import { buildDocSection, buildViews, CONTAINERS, fingerprintOf, readDocSection, renderTableHtml } from './render.mjs';
import {
  buildTable,
  findDescriptionProblems,
  findForbidden,
  findModuleFileProblems,
  findRulesToClosed,
  findUnmapped,
  findUnmappedTargets,
  findUnusedRules,
  MAX_DESCRIPTION,
  toModuleEdges,
  toUnitEdges,
} from './rules.mjs';

export const README = `${MODEL_DIR}/README.md`;
export const viewImageOf = (id) => `view-${id}.png`;
export const FINGERPRINTS_FILE = `${MODEL_DIR}/images/fingerprints.json`;
const ESLINT_CONFIGS = ['frontend/eslint.config.js', 'server/eslint.config.js'];
const IMPORT_LINTER_CONFIG = 'backend/pyproject.toml';
const REGENERATE = 'run `npm run architecture:images` and commit the result';

export const findEslintFolderRules = (text, packages = []) =>
  text.split('\n').flatMap((line, index) => {
    const bansFolder = /\^@\/|@\/\(/.test(line);
    const bansLibrary = /regex:\s*"\^/.test(line) && packages.some((name) => line.includes(name));
    return bansFolder || bansLibrary ? [index + 1] : [];
  });

const OUR_LAYER = /"nightdokk\.(app|api|adapters|bootstrap|core|features\.\*\.(models|ports|service|sqlite|api))"/;

export function findImportLinterLayerRules(text, packages = []) {
  const found = [];
  let inForbidden = false;
  for (const [index, line] of text.split('\n').entries()) {
    if (/^\s*forbidden_modules\s*=/.test(line)) inForbidden = true;
    const namesLibrary = packages.some((name) => line.includes(`"${name}"`));
    if (inForbidden && (OUR_LAYER.test(line) || namesLibrary)) found.push(index + 1);
    if (inForbidden && line.includes(']')) inForbidden = false;
  }
  return found;
}

const ENDPOINT_FILE = /^backend\/src\/nightdokk\/(api\/|features\/[^/]+\/api\.py$)/;
const ADAPTERS = 'backend/src/nightdokk/adapters/';
const PORTS = 'backend/src/nightdokk/core/ports.py';
const STORAGE_NAME = /(Port|Repository|Repositories)$/;
const ERROR_NAME = /Error$/;

const storageImportsOf = (edge) => {
  const names = edge.names ?? [];
  if (edge.toFile?.startsWith(ADAPTERS)) return [edge.specifier];
  if (edge.toFile === PORTS) {
    const notErrors = names.filter((name) => !ERROR_NAME.test(name));
    return names.length === 0 ? [edge.specifier] : notErrors;
  }
  return names.filter((name) => STORAGE_NAME.test(name));
};

export const findEndpointStorageImports = (fileImports) =>
  fileImports.flatMap((edge) =>
    ENDPOINT_FILE.test(edge.file) ? storageImportsOf(edge).map((name) => `${edge.file}:${edge.line} ${name}`) : [],
  );

export const codeFilesOf = (files) =>
  files.filter(
    (file) => (/^(frontend|server)\/src\//.test(file) && isTsFile(file)) || (file.startsWith('backend/src/') && file.endsWith('.py')),
  );

export async function collect({ withoutViews = false } = {}) {
  const model = await loadModel({ withoutViews });
  const files = codeFilesOf(listTrackedFiles(ROOT));
  const fileImports = [...readTsImports(ROOT, files), ...readPythonImports(ROOT)];
  const edges = toUnitEdges(fileImports, model.elementPaths, model.packageOwners);
  const moduleEdges = toModuleEdges(fileImports, model.modules);
  const tables = CONTAINERS.map((container) => buildTable(model, edges, container.id));
  return { model, files, fileImports, edges, moduleEdges, tables };
}

export function findStale({ model, edges, moduleEdges = [], tables }, read) {
  const stale = [];
  const stored = JSON.parse(read(FINGERPRINTS_FILE) ?? '{}');
  for (const [index, container] of CONTAINERS.entries()) {
    if (read(`${MODEL_DIR}/images/${container.image}`) === undefined) stale.push(`${container.image}: missing`);
    if (stored[container.image] !== fingerprintOf(renderTableHtml(tables[index], container.name))) {
      stale.push(`${FINGERPRINTS_FILE}: ${container.image} does not show the current rules and imports`);
    }
  }
  for (const [id, hash] of Object.entries(model.viewHashes ?? {})) {
    const image = viewImageOf(id);
    if (read(`${MODEL_DIR}/images/${image}`) === undefined) stale.push(`${image}: missing`);
    if (stored[image] !== hash) stale.push(`${FINGERPRINTS_FILE}: ${image} does not show the current view ${id}`);
  }
  if ((read(VIEWS_FILE) ?? '').replaceAll('\r\n', '\n') !== buildViews(model, edges, moduleEdges)) {
    stale.push(`${VIEWS_FILE}: does not match the model`);
  }
  const section = readDocSection(read(README) ?? '');
  if (section === undefined) stale.push(`${README}: the generated part or its markers are missing`);
  else if (section !== buildDocSection(model, tables)) stale.push(`${README}: the generated part does not match the model`);
  return stale;
}

const readIfExists = (relativePath) => {
  const absolute = path.join(ROOT, relativePath);
  return fs.existsSync(absolute) ? fs.readFileSync(absolute, 'utf-8') : undefined;
};

const report = (title, lines) => {
  if (lines.length === 0) return false;
  console.error(title);
  console.error(lines.map((line) => `  ${line}`).join('\n'));
  return true;
};

async function main() {
  let collected;
  try {
    collected = await collect();
  } catch (error) {
    console.error(error.message);
    console.error(`If the errors are in ${VIEWS_FILE}, ${REGENERATE}.`);
    process.exitCode = 1;
    return;
  }
  const { model, files, fileImports, edges } = collected;
  const forbidden = findForbidden(model, edges);
  const failed = [
    report(`Parts in ${MODEL_DIR} need a description of 1 to ${MAX_DESCRIPTION} characters:`, findDescriptionProblems(model.units)),
    report(`Generated files that do not match the model and the imports in the code; ${REGENERATE}:`, findStale(collected, readIfExists)),
    report(
      `Rules on our folders and the model's libraries belong in ${MODEL_DIR}/model.c4; remove them from the ESLint config:`,
      ESLINT_CONFIGS.flatMap((config) =>
        findEslintFolderRules(readIfExists(config) ?? '', Object.keys(model.packageOwners)).map((line) => `${config}:${line}`),
      ),
    ),
    report(
      `Rules on our layers and the model's libraries belong in ${MODEL_DIR}/model.c4; remove them from ${IMPORT_LINTER_CONFIG}:`,
      findImportLinterLayerRules(readIfExists(IMPORT_LINTER_CONFIG) ?? '', Object.keys(model.packageOwners)).map(
        (line) => `${IMPORT_LINTER_CONFIG}:${line}`,
      ),
    ),
    report(
      'Endpoints that import an adapter, a port, or a repository (from core/ports.py only errors); give them a service from app/ that does the work instead:',
      findEndpointStorageImports(fileImports),
    ),
    report(
      'Rules that point to a #closed part, which nothing outside it may import:',
      findRulesToClosed(model).map((rule) => `${rule.file}:${rule.line} ${rule.source} -> ${rule.target}`),
    ),
    report(
      `Modules in ${MODEL_DIR}/model.c4 that name their file (metadata file), and the files they should name:`,
      findModuleFileProblems(model, files),
    ),
    report(
      `Code files in no part of ${MODEL_DIR}/model.c4; add their folder to a part's metadata path:`,
      findUnmapped(files, model.elementPaths),
    ),
    report(
      'Imports of files in no part of the model:',
      findUnmappedTargets(fileImports, model.elementPaths).map((edge) => `${edge.file}:${edge.line} "${edge.specifier}"`),
    ),
    report(
      `Imports that no rule in ${MODEL_DIR}/model.c4 allows (${forbidden.length}):`,
      forbidden.map((edge) => `${edge.file}:${edge.line} "${edge.specifier}"${edge.typeOnly ? ' (types)' : ''} ${edge.from} -> ${edge.to}`),
    ),
  ].some(Boolean);

  const unused = findUnusedRules(model, edges);
  if (unused.length > 0) {
    console.info(`Rules that no code uses yet (${unused.length}), drawn dashed:`);
    console.info(unused.map((rule) => `  ${rule.source} -> ${rule.target}`).join('\n'));
  }
  if (failed) process.exitCode = 1;
  else console.info(`Architecture check passed: ${edges.length} imports between parts match ${MODEL_DIR}/model.c4`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
