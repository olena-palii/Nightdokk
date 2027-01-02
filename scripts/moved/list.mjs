import path from 'node:path';

export const LIST_FOLDER = 'server/moved';

const LEFT_OUT = /^left out, because .*\p{L}/u;
const REPLACED = /^replaced by .*\p{L}/u;
const PATH_IN_TEXT = /(?<![\w./-])server\/[\w./-]*\.\w+/g;

const HOW = {
  file: 'write `<Python file> | <hash> | moved to <file>, <file>`, or instead of "moved to": "parts moved to <file>" or "left out, because <reason>". A file that stays: `<Python file> | stays`',
  name: 'write `  <name>`, `  <name> | moved to <file> <name>`, `  <name> | replaced by <what>` or `  <name> | left out, because <reason>`',
};

const isInside = (file) => !path.posix.normalize(file).startsWith('..') && !path.posix.isAbsolute(file);

function readOutcome(text, isFile) {
  if (LEFT_OUT.test(text)) return { kind: 'left out', targets: text.match(PATH_IN_TEXT) ?? [] };
  if (REPLACED.test(text) && !isFile) return { kind: 'replaced', targets: text.match(PATH_IN_TEXT) ?? [] };
  const moved = /^(parts )?moved to (\S.*)$/.exec(text);
  if (!moved || (moved[1] && !isFile)) return undefined;
  if (!isFile) {
    const [target, ...name] = moved[2].split(' ');
    return name.length > 0 ? { kind: 'moved', targets: [target], name: name.join(' ') } : undefined;
  }
  return { kind: moved[1] ? 'parts' : 'moved', targets: moved[2].split(',').map((target) => target.trim()) };
}

function readFileLine(line) {
  const [source, ...rest] = line.split(' | ');
  if (rest.length === 1 && rest[0] === 'stays') return { source, outcome: { kind: 'stays', targets: [] } };
  const [hash, ...outcome] = rest;
  return { source, hash, outcome: readOutcome(outcome.join(' | '), true) };
}

function readNameLine(line) {
  const [name, ...outcome] = line.split(' | ');
  return { name, outcome: outcome.length === 0 ? { kind: 'same name', targets: [] } : readOutcome(outcome.join(' | '), false) };
}

export function parseList(file, text) {
  const blocks = [];
  const problems = [];
  for (const [index, line] of text.split('\n').entries()) {
    if (line.trim() === '' || line.startsWith('#')) continue;
    const at = `${file}:${index + 1}`;
    const isName = /^\s/.test(line);
    const read = isName ? readNameLine(line.trim()) : readFileLine(line.trim());
    if (!read.outcome || (isName && blocks.length === 0) || !read.outcome.targets.every(isInside)) {
      problems.push(`${at}: ${HOW[isName ? 'name' : 'file']}`);
    }
    if (!isName) blocks.push({ at, ...read, names: new Map() });
    else blocks.at(-1)?.names.set(read.name, { at, outcome: read.outcome });
  }
  return { blocks, problems };
}
