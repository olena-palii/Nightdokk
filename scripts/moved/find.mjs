import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { loadTypeScript } from '../architecture/imports.mjs';
import { ROOT } from '../architecture/model.mjs';
import { LIST_FOLDER, parseList } from './list.mjs';
import { readTypeScript, routeOf, wordsOf } from './read_typescript.mjs';

const PYTHON_FOLDERS = ['backend/src/nightdokk', 'backend/tests'];
const SCHEMA = 'backend/src/nightdokk/adapters/sqlite/schema.sql';

function readPython(root, files) {
  if (files.length === 0) return {};
  const script = path.join(ROOT, 'scripts/moved/read_python.py');
  const output = execFileSync('uv', ['run', '--frozen', 'python', script, root, ...files], {
    cwd: path.join(ROOT, 'backend'),
    encoding: 'utf-8',
    maxBuffer: 32 * 1024 * 1024,
  });
  return Object.fromEntries(
    Object.entries(JSON.parse(output)).map(([file, found]) => [file, found.map(([kind, name]) => ({ kind, name }))]),
  );
}

const listFiles = (root, folder) =>
  fs.existsSync(path.join(root, folder))
    ? fs.readdirSync(path.join(root, folder), { recursive: true }).map((file) => `${folder}/${file.split(path.sep).join('/')}`)
    : [];

const isFile = (root, file) => fs.existsSync(path.join(root, file)) && fs.statSync(path.join(root, file)).isFile();

export const hashOf = (root, file) =>
  createHash('sha256')
    .update(fs.readFileSync(path.join(root, file)))
    .digest('hex')
    .slice(0, 12);

export function spellings(name) {
  const bare = name.replace(/^_+|_+$/g, '');
  const camel = bare.toLowerCase().replace(/_+(\w)/g, (_, letter) => letter.toUpperCase());
  return bare.includes('_') ? [bare, camel] : [bare];
}

const ownerOf = (name) => /^(\w+)[. ]/.exec(name)?.[1];

const bareName = (name) =>
  name
    .split('.')
    .map((part) => spellings(part)[0])
    .join('.');

function pythonFacts(entries) {
  const named = (kinds) => entries.filter(({ kind }) => kinds.includes(kind)).map(({ name }) => name);
  return {
    names: new Set(named(['function', 'class', 'constant']).map(bareName)),
    values: new Set(),
    functions: new Set(named(['function']).map(bareName)),
    tests: new Set(named(['test']).map(testWords)),
    routes: new Set(named(['route']).map(routeKey)),
    texts: new Set(named(['setting'])),
    wired: new Set(named(['job']).map((name) => name.slice('job '.length))),
    database: new Set(named(['database'])),
  };
}

const testWords = (name) => wordsOf(name.replace(/^(test_|Test)/, '').replace(/_|(?<=[a-z])(?=[A-Z])/g, ' '));

const routeKey = (name) => routeOf(...name.split(' '));

function hasName(names, name, spelled, owner) {
  const outer = name.split('.').slice(0, -1);
  const owners = owner ? [owner] : outer.flatMap(spellings);
  return spelled.some((each) => (owners.length > 0 ? owners.some((known) => names.has(`${known}.${each}`)) : names.has(each)));
}

function hasSameName(facts, { kind, name, hasTwin }, owner) {
  const spelled = spellings(name.split('.').at(-1));
  if (kind === 'constant' && hasName(facts.values, name, hasTwin ? spelled.slice(0, 1) : spelled, owner)) return true;
  if (!hasTwin) return hasName(facts.names, name, spelled, owner);
  return kind === 'function' ? hasName(facts.functions, name, spelled, owner) : hasName(facts.names, name, spelled.slice(0, 1), owner);
}

const PARTNER = {
  test: (facts, name) => facts.tests.has(testWords(name)),
  route: (facts, name) => facts.routes.has(routeKey(name)),
  setting: (facts, name) => facts.texts.has(name),
  job: (facts, name) => spellings(name.replace(/^job /, '')).some((spelled) => facts.wired.has(spelled)),
  database: (facts, name) => !!facts.database?.has(name),
  file: () => true,
};

const hasPartner = (facts, entry, owner) =>
  PARTNER[entry.kind] ? PARTNER[entry.kind](facts, entry.name) : hasSameName(facts, entry, owner);

function isSettled(block, entry, factsOf, isOnlyOne) {
  const own = block.names.get(entry.name)?.outcome;
  const owner = block.names.get(ownerOf(entry.name))?.outcome;
  if (block.outcome.kind === 'stays' || own?.kind === 'replaced') return true;
  if ([block.outcome, own, owner].some((outcome) => outcome?.kind === 'left out')) return true;
  if (own?.kind === 'moved') return hasPartner(factsOf(own.targets[0]), { kind: entry.kind, name: own.name });
  if (owner?.kind === 'moved' && hasPartner(factsOf(owner.targets[0]), entry, owner.name)) return true;
  if (entry.kind === 'job' && !own) return false;
  return block.outcome.targets.some((target) => {
    const facts = factsOf(target);
    return hasPartner(facts, entry) || (isOnlyOne(entry) && hasSameName(facts, { ...entry, name: entry.name.split('.').at(-1) }));
  });
}

const isClaimed = (block, { name }) => block.outcome.kind !== 'parts' || block.names.has(name) || block.names.has(ownerOf(name));

function checkBlock(root, block, entries) {
  if (!entries) return [`${block.at}: there is no Python file ${block.source}. Correct the line, or remove it if the file is gone`];
  const problems = [];
  if (block.hash !== undefined && block.hash !== hashOf(root, block.source)) {
    return [
      `${block.at}: ${block.source} is not the file that was moved (${block.hash}). Carry the change over, then write ${hashOf(root, block.source)}`,
    ];
  }
  for (const [name, { at }] of block.names) {
    if (!entries.some((entry) => entry.name === name)) problems.push(`${at}: ${block.source} has no ${name}`);
  }
  const targets = [block, ...block.names.values()].flatMap(({ at, outcome }) => outcome.targets.map((target) => ({ at, target })));
  for (const { at, target } of targets) {
    if (!isFile(root, target)) problems.push(`${at}: there is no file ${target}`);
    else if (target === block.source) problems.push(`${at}: ${target} is the Python file itself`);
  }
  return problems;
}

function readBlocks(root) {
  const lists = listFiles(root, LIST_FOLDER).filter((file) => file.endsWith('.txt'));
  const read = lists.sort().map((file) => parseList(file, fs.readFileSync(path.join(root, file), 'utf-8')));
  return { blocks: read.flatMap(({ blocks }) => blocks), problems: read.flatMap(({ problems }) => problems) };
}

function targetReader(root, blocks) {
  const targets = blocks.flatMap((block) => [block, ...block.names.values()].flatMap(({ outcome }) => outcome.targets));
  const existing = [...new Set(targets)].filter((target) => isFile(root, target));
  const inPython = readPython(
    root,
    existing.filter((target) => /\.(py|sql)$/.test(target)),
  );
  const inTypeScript = existing.filter((target) => /\.[cm]?[jt]sx?$/.test(target));
  const ts = inTypeScript.length > 0 ? loadTypeScript(ROOT) : undefined;
  const facts = new Map(Object.entries(inPython).map(([target, entries]) => [target, pythonFacts(entries)]));
  for (const target of inTypeScript) facts.set(target, readTypeScript(ts, target, fs.readFileSync(path.join(root, target), 'utf-8')));
  return (target) => facts.get(target) ?? pythonFacts([]);
}

export function findMoved(root) {
  const sources = PYTHON_FOLDERS.flatMap((folder) => listFiles(root, folder)).filter((file) => file.endsWith('.py') || file === SCHEMA);
  const python = readPython(root, sources.sort());
  const { blocks, problems } = readBlocks(root);
  if (sources.length === 0) problems.push(`There is no Python file in ${PYTHON_FOLDERS.join(' or ')}`);
  const readable = blocks.filter((block) => [block, ...block.names.values()].every(({ outcome }) => outcome));
  const checked = readable.map((block) => ({ block, problems: checkBlock(root, block, python[block.source]) }));
  problems.push(...checked.flatMap((each) => each.problems));
  const sound = checked.filter((each) => each.problems.length === 0).map(({ block }) => block);
  const factsOf = targetReader(root, sound);

  const entries = Object.entries(python).flatMap(([file, found]) => {
    const lastNames = found.map(({ name }) => name.split('.').at(-1));
    const camel = (name) =>
      name
        .split('.')
        .map((part) => spellings(part).at(-1))
        .join('.');
    const hasTwin = ({ name }) => found.some((other) => other.name !== name && camel(other.name) === camel(name));
    const isOnlyOne = ({ kind, name }) => kind === 'function' && lastNames.filter((each) => each === name.split('.').at(-1)).length === 1;
    const claims = sound.filter((block) => block.source === file);
    return found.map((each) => {
      const entry = { ...each, hasTwin: hasTwin(each) };
      const claimed = claims.filter((block) => isClaimed(block, entry));
      const isOpen = !claimed.some((block) => isSettled(block, entry, factsOf, isOnlyOne));
      if (isOpen && claimed.length > 0) problems.push(`${claimed[0].at}: ${entry.name} of ${file} has no partner`);
      return { file, ...each, isOpen };
    });
  });
  return { entries, problems };
}
