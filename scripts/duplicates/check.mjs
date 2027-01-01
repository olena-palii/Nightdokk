import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { listTrackedFiles, loadTypeScript } from '../architecture/imports.mjs';
import { ROOT } from '../architecture/model.mjs';
import { prepareTs } from './prepare.mjs';

export const ALLOW_LIST = 'scripts/duplicates/allowed.txt';
const JSCPD = 'frontend/node_modules/jscpd/run-jscpd.js';
const PYTHON_PREPARE = 'scripts/duplicates/prepare_python.py';

export const JSCPD_OPTIONS = [
  '--format',
  'typescript,tsx,python',
  '--min-tokens',
  '50',
  '--min-lines',
  '5',
  '--max-gap-lines',
  '3',
  '--ignore-identifiers',
  '--no-gitignore',
  '--fail-on-empty',
  '--reporters',
  'json',
  '--silent',
];

export const isScanned = (file) =>
  ((/^(frontend|server)\/src\//.test(file) && /\.tsx?$/.test(file) && !file.endsWith('.d.ts')) ||
    (file.startsWith('backend/src/') && file.endsWith('.py'))) &&
  !/\.test\.tsx?$/.test(file) &&
  !file.split('/').includes('test') &&
  !file.startsWith('frontend/src/mocks/') &&
  !file.split('/').includes('__pycache__');

const SOURCES = ['frontend/src', 'server/src', 'backend/src'];

const listFiles = () =>
  [
    ...new Set([
      ...listTrackedFiles(ROOT),
      ...execFileSync('git', ['ls-files', '-z', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf-8' })
        .split('\0')
        .filter(Boolean),
    ]),
  ].filter((file) => fs.existsSync(path.join(ROOT, file)));

export const findIgnoreComments = (files, read) =>
  files.flatMap((file) =>
    read(file)
      .split('\n')
      .flatMap((line, index) => (line.includes('jscpd:ignore') ? [`${file}:${index + 1}`] : [])),
  );

const overlapsItself = (clone) =>
  clone.first.file === clone.second.file && clone.first.start <= clone.second.end && clone.second.start <= clone.first.end;

export function readClones(report, folder) {
  const fragment = ({ name, start, end }) => ({ file: path.relative(folder, name).split(path.sep).join('/'), start, end });
  return report.duplicates
    .map((duplicate) => ({ first: fragment(duplicate.firstFile), second: fragment(duplicate.secondFile), lines: duplicate.lines }))
    .filter((clone) => !overlapsItself(clone));
}

export const pairKey = (a, b) => [a, b].sort().join(' | ');

export function parseAllowList(text) {
  const pairs = new Map();
  const problems = [];
  for (const [index, line] of text.split('\n').entries()) {
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue;
    const [first, second, ...reason] = line.split('|').map((part) => part.trim());
    if (!first || !second || reason.join('|').trim() === '') {
      problems.push(`${ALLOW_LIST}:${index + 1}: write it as \`first file | second file | reason\``);
    } else {
      pairs.set(pairKey(first, second), reason.join('|').trim());
    }
  }
  return { pairs, problems };
}

export function compare(clones, allowed) {
  const found = new Set(clones.map((clone) => pairKey(clone.first.file, clone.second.file)));
  return {
    fresh: clones.filter((clone) => !allowed.has(pairKey(clone.first.file, clone.second.file))),
    unused: [...allowed.keys()].filter((key) => !found.has(key)),
  };
}

const place = ({ file, start, end }) => `${file}:${start}-${end}`;

function prepareCopies(files, folder) {
  const ts = loadTypeScript(ROOT);
  let cut = 0;
  const python = [];
  for (const file of files) {
    const target = path.join(folder, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const text = fs.readFileSync(path.join(ROOT, file), 'utf-8');
    if (file.endsWith('.py')) {
      fs.writeFileSync(target, text);
      python.push(target);
    } else {
      fs.writeFileSync(
        target,
        prepareTs(ts, file, text, () => ++cut),
      );
    }
  }
  execFileSync('uv', ['run', '--frozen', 'python', path.join(ROOT, PYTHON_PREPARE)], {
    cwd: path.join(ROOT, 'backend'),
    input: JSON.stringify(python),
    stdio: ['pipe', 'inherit', 'inherit'],
  });
}

function findClones(files) {
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nightdokk-duplicates-')));
  try {
    prepareCopies(files, folder);
    const output = path.join(folder, '.report');
    const sources = SOURCES.filter((source) => fs.existsSync(path.join(folder, source)));
    execFileSync(process.execPath, [path.join(ROOT, JSCPD), ...sources, ...JSCPD_OPTIONS, '--absolute', '--output', output], {
      cwd: folder,
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    return readClones(JSON.parse(fs.readFileSync(path.join(output, 'jscpd-report.json'), 'utf-8')), folder);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

function main() {
  const files = listFiles().filter(isScanned);
  const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf-8');
  const ignores = findIgnoreComments(files, read);
  const allowText = fs.existsSync(path.join(ROOT, ALLOW_LIST)) ? read(ALLOW_LIST) : '';
  const { pairs, problems } = parseAllowList(allowText);
  const { fresh, unused } = compare(findClones(files), pairs);
  let failed = false;
  const report = (title, lines) => {
    if (lines.length === 0) return;
    failed = true;
    console.error(title);
    console.error(lines.map((line) => `  ${line}`).join('\n'));
  };
  report('`jscpd:ignore` would hide code from the duplicate check; remove these comments:', ignores);
  report('Lines of the allow-list that cannot be read:', problems);
  report(
    `The same code is written twice (${fresh.length}). Move it into one function, hook or component that both places use, then run \`npm run check:duplicates\` again:`,
    fresh.map((clone) => `${place(clone.first)}  =  ${place(clone.second)}  (${clone.lines} lines)`),
  );
  if (fresh.length > 0) {
    console.error(
      `Only when both copies must stay, add the pair to ${ALLOW_LIST} with the reason; the review of the pull request decides.`,
    );
  }
  report(`Pairs in ${ALLOW_LIST} that no longer share code; remove them:`, unused);
  if (failed) process.exitCode = 1;
  else console.info(`Duplicate check passed: ${files.length} files, no code written twice outside ${ALLOW_LIST}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
