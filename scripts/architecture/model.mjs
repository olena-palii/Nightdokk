import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isWithin } from './paths.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const MODEL_DIR = 'docs/architecture';
export const VIEWS_FILE = `${MODEL_DIR}/views.generated.c4`;
export const EXPORTED_VIEWS = ['index', 'startSession', 'finishSession'];
export const RULE_KINDS = ['imports', 'importsTypes'];

export const containerOf = (element) => element.split('.').slice(0, 2).join('.');

export function layerOf(unit, units) {
  const parts = unit.split('.');
  for (let length = 1; length < parts.length; length += 1) {
    const ancestor = parts.slice(0, length).join('.');
    if (units.has(ancestor)) return ancestor;
  }
  return unit;
}

export const covers = (rule, edge) =>
  isWithin(edge.from, rule.source) && isWithin(edge.to, rule.target) && (rule.kind === 'imports' || edge.typeOnly === true);

const listOf = (element, key) => {
  const values = element.getMetadata(key);
  if (values === undefined) return [];
  return Array.isArray(values) ? values : [values];
};

const descriptionOf = (element) => {
  const description = element.$element.description;
  return description?.txt ?? description?.md ?? '';
};

const sourceFileOf = (uri) => (uri.startsWith('file:') ? path.relative(ROOT, fileURLToPath(uri)).split(path.sep).join('/') : uri);

export const bySource = (a, b) => path.basename(a.file).localeCompare(path.basename(b.file)) || a.line - b.line;

export async function readModel(likec4) {
  if (likec4.hasErrors()) {
    const errors = likec4.getErrors().map((error) => `  ${error.sourceFsPath}:${error.line} ${error.message}`);
    throw new Error(`LikeC4 cannot parse the architecture model:\n${errors.join('\n')}`);
  }
  const model = await likec4.computedModel();
  const elements = [...model.elements()];
  const units = elements
    .filter((element) => listOf(element, 'path').length + listOf(element, 'package').length > 0)
    .map((element) => ({
      id: element.id,
      name: element.title,
      description: descriptionOf(element),
      tags: [...element.tags],
      paths: listOf(element, 'path'),
      packages: listOf(element, 'package'),
    }));
  const rules = [...model.relationships()]
    .filter((relation) => RULE_KINDS.includes(relation.kind))
    .map((relation) => {
      const location = likec4.languageServices.locate({ relation: relation.id });
      return {
        source: relation.source.id,
        target: relation.target.id,
        kind: relation.kind,
        file: location ? sourceFileOf(location.uri) : MODEL_DIR,
        line: location ? location.range.start.line + 1 : 0,
      };
    })
    .sort(bySource);
  const modules = elements
    .filter((element) => listOf(element, 'file').length > 0)
    .map((element) => ({ id: element.id, file: listOf(element, 'file')[0], parent: element.id.split('.').slice(0, -1).join('.') }));
  const tagged = (tag) => new Set(units.filter((unit) => unit.tags.includes(tag)).map((unit) => unit.id));
  const viewHashes = Object.fromEntries(EXPORTED_VIEWS.map((id) => [id, model.view(id).$view.hash]));
  return {
    units,
    rules,
    modules,
    viewHashes,
    elementPaths: Object.fromEntries(units.filter((unit) => unit.paths.length > 0).map((unit) => [unit.id, unit.paths])),
    packageOwners: Object.fromEntries(units.flatMap((unit) => unit.packages.map((name) => [name, unit.id]))),
    shared: tagged('shared'),
    closed: tagged('closed'),
  };
}

async function openLikeC4(workspace) {
  const resolved = createRequire(path.join(ROOT, MODEL_DIR, 'package.json')).resolve('likec4');
  const { LikeC4 } = await import(pathToFileURL(resolved).href);
  return LikeC4.fromWorkspace(workspace, { logger: false });
}

async function openAndRead(workspace) {
  const likec4 = await openLikeC4(workspace);
  try {
    return await readModel(likec4);
  } finally {
    await likec4.dispose();
  }
}

export async function loadModel({ withoutViews = false } = {}) {
  const modelDir = path.join(ROOT, MODEL_DIR);
  if (!withoutViews) return openAndRead(modelDir);
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'architecture-'));
  try {
    for (const entry of fs.readdirSync(modelDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name !== path.basename(VIEWS_FILE)) {
        fs.copyFileSync(path.join(modelDir, entry.name), path.join(workspace, entry.name));
      }
    }
    return await openAndRead(workspace);
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
}
