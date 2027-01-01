import { ROOT } from '../architecture/model.mjs';
import { findMoved, hashOf } from './find.mjs';
import { STREAMS, streamOf } from './streams.mjs';

const COLUMNS = [
  ['functions', ['function']],
  ['classes', ['class']],
  ['constants', ['constant']],
  ['tests', ['test']],
  ['others', ['route', 'job', 'setting', 'database', 'file']],
];

const openOf = (entries) => entries.filter(({ isOpen }) => isOpen);
const filesOf = (entries) => [...new Set(entries.map(({ file }) => file))];

function printStreams(entries) {
  const row = (name, own) => {
    const open = openOf(own);
    const kinds = COLUMNS.map(([, kinds]) => open.filter(({ kind }) => kinds.includes(kind)).length);
    return [name, filesOf(open).length, open.length, ...kinds];
  };
  const rows = STREAMS.map((stream) =>
    row(
      stream,
      entries.filter(({ file }) => streamOf(file) === stream),
    ),
  );
  const table = [['open in', 'files', 'entries', ...COLUMNS.map(([name]) => name)], ...rows, row('all', entries)];
  for (const cells of table) console.log(cells.map((cell, index) => (index === 0 ? cell.padEnd(8) : String(cell).padStart(10))).join(''));
}

function printFiles(entries) {
  for (const file of filesOf(entries)) {
    console.log(`${String(openOf(entries.filter((entry) => entry.file === file)).length).padStart(5)} open  ${file}`);
  }
}

function printFile(entries) {
  const open = openOf(entries);
  console.log(`${entries[0].file} | ${hashOf(ROOT, entries[0].file)} | moved to `);
  console.log(open.length === 0 ? 'Nothing is open.' : open.map(({ name }) => `  ${name}`).join('\n'));
}

function print(entries, wanted) {
  if (!wanted) return printStreams(entries);
  const found = entries.filter(({ file }) => streamOf(file) === wanted || file.endsWith(wanted));
  if (found.length === 0) throw new Error(`Name a stream (${STREAMS.join(', ')}) or the end of a Python file's path, not ${wanted}`);
  return filesOf(found).length === 1 ? printFile(found) : printFiles(found);
}

const options = process.argv.slice(2);
const { entries, problems } = findMoved(ROOT);
if (options.includes('--check')) {
  const open = openOf(entries).length;
  if (options.includes('--all') && open > 0) problems.push(`${open} entries are open. \`npm run moved\` shows where`);
  if (problems.length > 0) {
    console.error(problems.join('\n'));
    process.exitCode = 1;
  } else console.log(`Moved list check passed: ${entries.length - open} entries moved, ${open} still open`);
} else print(entries, options[0]);
