import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadTypeScript } from '../architecture/imports.mjs';
import { ROOT } from '../architecture/model.mjs';
import { findTsViolations } from './typescript.mjs';

export const ALLOW_LIST = 'scripts/test-hygiene/allowed.txt';
const DOCS = 'docs/development.md#test-hygiene';
const PYTHON_READER = 'scripts/test-hygiene/read_python.py';
const SEARCHED = ['backend/src', 'backend/tests', 'backend/models', 'frontend/src', 'frontend/e2e', 'server/src', 'scripts'];
const PACKAGES = ['frontend', 'server'];
const CONFIG = /^(frontend|server)\/(vite|vitest|playwright)[^/]*\.[cm]?[jt]s$/;
const CONFIG_FILES = [
  'package.json',
  'frontend/package.json',
  'server/package.json',
  'backend/pyproject.toml',
  'lefthook.yml',
  ...['', 'backend/'].flatMap((folder) => ['pytest.ini', 'tox.ini', 'setup.cfg'].map((name) => `${folder}${name}`)),
];
const WORKFLOWS = '.github/workflows';

const ADVICE = {
  sleep: 'sleeps or polls for real: wait for an event, or use a fake clock or fake timers',
  retry: 'retries: find what makes it fail and fix that',
  skip: 'is skipped without a reason: say why, or delete the test',
  only: 'runs only the focused tests: remove .only',
};

const isPythonTest = (file) => /^backend\/(tests\/.*|(.*\/)?(test_[^/]*|[^/]*_test|conftest))\.py$/.test(file);
const TRIALS = 'server/src/test/trial/';
const isTsTest = (file) =>
  /\.(test|spec)\.[cm]?[jt]sx?$/.test(file) ||
  (!file.startsWith(TRIALS) && /^(frontend\/(src\/test|e2e)|server\/src\/test)\//.test(file) && /\.[cm]?[jt]sx?$/.test(file));

function listFiles(root) {
  const at = (folder) => path.join(root, folder);
  const nested = SEARCHED.filter((folder) => fs.existsSync(at(folder))).flatMap((folder) =>
    fs.readdirSync(at(folder), { recursive: true }).map((file) => `${folder}/${file.split(path.sep).join('/')}`),
  );
  const top = PACKAGES.filter((folder) => fs.existsSync(at(folder))).flatMap((folder) =>
    fs.readdirSync(at(folder)).map((file) => `${folder}/${file}`),
  );
  return [...nested, ...top].filter((file) => !file.split('/').includes('node_modules')).sort();
}

function readPython(root, files) {
  if (files.length === 0) return [];
  const absolute = files.map((file) => path.join(root, file));
  const output = execFileSync('uv', ['run', '--frozen', 'python', path.join(ROOT, PYTHON_READER), ...absolute], {
    cwd: path.join(ROOT, 'backend'),
    encoding: 'utf-8',
  });
  const found = JSON.parse(output);
  return files.flatMap((file, index) => found[absolute[index]].map(([rule, line, place]) => ({ file, rule, line, place })));
}

function readTypeScript(root, files) {
  if (files.length === 0) return [];
  const ts = loadTypeScript(ROOT);
  return files.flatMap((file) =>
    findTsViolations(ts, file, fs.readFileSync(path.join(root, file), 'utf-8'), { isConfig: CONFIG.test(file) }).map((violation) => ({
      file,
      ...violation,
    })),
  );
}

function listConfigs(root) {
  const workflows = path.join(root, WORKFLOWS);
  const found = fs.existsSync(workflows) ? fs.readdirSync(workflows).filter((file) => /\.ya?ml$/.test(file)) : [];
  return [...CONFIG_FILES, ...found.map((file) => `${WORKFLOWS}/${file}`)].filter((file) => fs.existsSync(path.join(root, file)));
}

export function findViolations(root) {
  const files = listFiles(root);
  return [
    ...readPython(root, [...files.filter(isPythonTest), ...listConfigs(root)]),
    ...readTypeScript(
      root,
      files.filter((file) => isTsTest(file) || CONFIG.test(file)),
    ),
  ];
}

const keyOf = ({ file, place, rule }) => [file, place.replaceAll('|', '/').replace(/\s+/g, ' '), rule].join(' | ');

export function parseAllowList(text) {
  const entries = [];
  const problems = [];
  for (const [index, line] of text.split('\n').entries()) {
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue;
    const [file, place, rule, ...reason] = line.split('|').map((part) => part.trim());
    if (!file || !place || !Object.hasOwn(ADVICE, rule) || reason.join('|').trim() === '') {
      problems.push(`${ALLOW_LIST}:${index + 1}: write it as \`file | function or test | sleep, retry, or skip | reason\``);
    } else {
      entries.push({ key: keyOf({ file, place, rule }), line: index + 1 });
    }
  }
  return { entries, problems };
}

export function findProblems(violations, allowText) {
  const { entries, problems } = parseAllowList(allowText);
  const unused = [...entries];
  const fresh = violations.filter((violation) => {
    const index = unused.findIndex((entry) => entry.key === keyOf(violation));
    if (index >= 0) unused.splice(index, 1);
    return index < 0;
  });
  return [
    ...problems,
    ...fresh.map(
      (violation) => `${violation.file}:${violation.line}: ${violation.place.replace(/\s+/g, ' ')} ${ADVICE[violation.rule]} (${DOCS}).`,
    ),
    ...unused.map((entry) => `${ALLOW_LIST}:${entry.line}: nothing breaks this rule any more, so remove the line: ${entry.key}`),
  ];
}

function main(root) {
  const allowFile = path.join(root, ALLOW_LIST);
  const allowText = fs.existsSync(allowFile) ? fs.readFileSync(allowFile, 'utf-8') : '';
  const problems = findProblems(findViolations(root), allowText);
  if (problems.length > 0) {
    console.error(problems.join('\n'));
    process.exitCode = 1;
  } else console.log('Test hygiene check passed: no new test sleeps, polls, retries, is focused, or is skipped without a reason');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(path.resolve(process.argv[2] ?? ROOT));
