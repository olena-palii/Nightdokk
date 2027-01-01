import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_LINES = 400;

const MAX_FILE_LINES = 500;

const GENERATED_FILES = ['api/schema.ts', 'executor/messages.ts'];

const LARGER_FOLDERS = {
  agents: 1300,
  experiments: 600,
  'run-report': 500,
};

const namesIn = (pattern) => (_path, text) => [...text.matchAll(pattern)].map(([, folder]) => folder);

const relativeFolders = (path, text) =>
  [...text.matchAll(/\b(?:from|import)\s*\(?\s*["'](\.[^"']+)/g)]
    .map(([, specifier]) => posix.join('features', posix.dirname(path), specifier).split('/'))
    .filter(([root]) => root === 'features')
    .map(([, folder]) => folder);

export const SIDES = {
  frontend: {
    root: 'frontend/src/features',
    source: 'frontend/src',
    code: /\.tsx?$/,
    test: /\.test\.tsx?$/,
    imports: namesIn(/\b(?:from|import)\s*\(?\s*["']@\/features\/([^/"']+)/g),
    loose: [],
  },
  backend: {
    root: 'backend/src/nightdokk/features',
    source: 'backend/src',
    code: /\.py$/,
    test: /(?:^|\/)test_[^/]*\.py$/,
    imports: namesIn(/\b(?:from|import)\s+nightdokk\.features\.(\w+)/g),
    loose: ['__init__.py'],
  },
  server: {
    root: 'server/src/features',
    source: 'server/src',
    code: /\.ts$/,
    test: /\.test\.ts$/,
    imports: relativeFolders,
    loose: [],
    mayBeEmpty: true,
  },
};

function findLoops(imports) {
  const reach = new Map();
  for (const start of imports.keys()) {
    const seen = new Set();
    const queue = [...imports.get(start)];
    while (queue.length > 0) {
      const next = queue.pop();
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(...(imports.get(next) ?? []));
    }
    reach.set(start, seen);
  }
  const loops = new Set();
  for (const [folder, seen] of reach) {
    if (seen.has(folder))
      loops.add(
        [...seen]
          .filter((other) => reach.get(other)?.has(folder))
          .sort()
          .join(', '),
      );
  }
  return [...loops];
}

export function checkFeatures(files, { side = SIDES.frontend, maxLines = MAX_LINES, larger = LARGER_FOLDERS } = {}) {
  const problems = [];
  const lines = new Map();
  const imports = new Map();

  for (const { path, text } of files) {
    const [folder, ...rest] = path.split('/');
    if (rest.length === 0) {
      if (!side.loose.includes(path)) problems.push(`${path}: move it into a feature folder`);
      continue;
    }
    if (side.test.test(path)) continue;
    lines.set(folder, (lines.get(folder) ?? 0) + text.trimEnd().split('\n').length);
    const used = imports.get(folder) ?? new Set();
    for (const other of side.imports(path, text)) if (other !== folder) used.add(other);
    imports.set(folder, used);
  }

  for (const [folder, count] of lines) {
    const limit = larger[folder] ?? maxLines;
    if (count > limit) problems.push(`${folder}/: ${count} lines, the limit is ${limit}. Move a feature into its own folder`);
  }
  for (const [folder, limit] of Object.entries(larger)) {
    const count = lines.get(folder) ?? 0;
    if (count <= maxLines) problems.push(`${folder}/: ${count} lines, so delete its larger limit (${limit})`);
  }
  for (const loop of findLoops(imports)) {
    problems.push(`${loop}: these folders depend on each other. Move what they share into its own folder`);
  }
  return problems;
}

export function checkFileLengths(files, { side = SIDES.frontend, maxLines = MAX_FILE_LINES } = {}) {
  return files
    .filter(({ path }) => !side.test.test(path) && !GENERATED_FILES.includes(path))
    .map(({ path, text }) => ({ path, count: text.trimEnd().split('\n').length }))
    .filter(({ count }) => count > maxLines)
    .map(({ path, count }) => `${path}: ${count} lines, the limit is ${maxLines}. Split the file`);
}

export const checkEndings = (names) =>
  names.filter((name) => /\.([cm][jt]s|[jt]sx|js)$/.test(name)).map((name) => `${name}: name it .ts, because the checks read only those`);

function readFeatures(side, folder = side.root) {
  const root = fileURLToPath(new URL(`../${folder}`, import.meta.url));
  if (side.mayBeEmpty && !existsSync(root)) return [];
  const files = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && side.code.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
    .map((file) => ({ path: relative(root, file).split(sep).join('/'), text: readFileSync(file, 'utf8') }));
  if (files.length === 0) throw new Error(`No feature files in ${root}`);
  return files;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = [
    ...checkFeatures(readFeatures(SIDES.frontend)).map((problem) => `frontend: ${problem}`),
    ...checkFeatures(readFeatures(SIDES.backend), { side: SIDES.backend, larger: {} }).map((problem) => `backend: ${problem}`),
    ...checkFeatures(readFeatures(SIDES.server), { side: SIDES.server, larger: {} }).map((problem) => `server: ${problem}`),
    ...checkFileLengths(readFeatures(SIDES.frontend, SIDES.frontend.source)).map((problem) => `frontend/src/${problem}`),
    ...checkFileLengths(readFeatures(SIDES.backend, SIDES.backend.source), { side: SIDES.backend }).map(
      (problem) => `backend/src/${problem}`,
    ),
    ...checkFileLengths(readFeatures(SIDES.server, SIDES.server.source), { side: SIDES.server }).map((problem) => `server/src/${problem}`),
  ];
  const serverFiles = readdirSync(fileURLToPath(new URL(`../${SIDES.server.source}`, import.meta.url)), { recursive: true });
  problems.push(...checkEndings(serverFiles).map((problem) => `server/src/${problem}`));
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exit(1);
}
