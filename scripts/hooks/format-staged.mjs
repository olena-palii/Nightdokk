import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const prettier = (path) => [process.execPath, path];
const fromStdin = (file) => ['--stdin-filepath', file];

const FORMATTERS = [
  {
    folder: 'frontend/',
    files: /^frontend\/.*\.(ts|tsx|js|mjs|json|css)$/,
    command: prettier('node_modules/prettier/bin/prettier.cjs'),
    write: ['--write', '--ignore-unknown'],
    stdin: fromStdin,
  },
  {
    folder: 'server/',
    files: /^server\/(src\/.*\.ts|[^/]*\.(ts|js|json))$/,
    command: prettier('node_modules/prettier/bin/prettier.cjs'),
    write: ['--write', '--ignore-unknown'],
    stdin: fromStdin,
  },
  {
    folder: '',
    files: /^(scripts\/.*\.(js|mjs)|package\.json)$/,
    command: prettier('frontend/node_modules/prettier/bin/prettier.cjs'),
    write: ['--write'],
    stdin: fromStdin,
  },
  {
    folder: 'backend/',
    files: /^backend\/.*\.py$/,
    command: ['uv', 'run', '--frozen', 'ruff', 'format'],
    write: [],
    stdin: (file) => ['--stdin-filename', file, '-'],
  },
];

function run([program, ...args], options = {}) {
  const result = spawnSync(program, args, { maxBuffer: 64 * 1024 * 1024, ...options });
  if (result.error) throw result.error;
  return result;
}

function gitOutput(args) {
  const result = run(['git', ...args]);
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout;
}

const gitFiles = (args) =>
  String(gitOutput([...args, '--name-only', '-z']))
    .split('\0')
    .filter(Boolean);

function writeFormatted(formatter, files) {
  if (files.length === 0) return [];
  const names = files.map((file) => file.slice(formatter.folder.length));
  const cwd = formatter.folder || '.';
  const result = run([...formatter.command, ...formatter.write, ...names], { cwd, stdio: 'inherit' });
  if (result.status !== 0) return [`Could not format: ${files.join(', ')}`];
  gitOutput(['add', '--', ...files]);
  return [];
}

function checkStaged(formatter, file) {
  const staged = gitOutput(['show', `:${file}`]);
  const name = file.slice(formatter.folder.length);
  const result = run([...formatter.command, ...formatter.stdin(name)], { cwd: formatter.folder || '.', input: staged });
  if (result.status !== 0) return [`Could not format ${file}: ${result.stderr}`];
  if (result.stdout.equals(staged)) return [];
  return [
    `${file} is staged only in part and is not formatted: stage the whole file, or run \`npm run format\` and stage your lines again.`,
  ];
}

function formatStaged(formatters = FORMATTERS) {
  const staged = gitFiles(['diff', '--cached', '--diff-filter=ACMR']);
  const changed = new Set(gitFiles(['diff']));
  return formatters.flatMap((formatter) => {
    const files = staged.filter((file) => formatter.files.test(file));
    const whole = files.filter((file) => !changed.has(file));
    const partly = files.filter((file) => changed.has(file));
    return [...writeFormatted(formatter, whole), ...partly.flatMap((file) => checkStaged(formatter, file))];
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const failure = String(gitOutput(['rev-parse', '--git-path', 'format-staged-failure'])).trim();
  if (process.argv[2] === 'report') {
    if (existsSync(failure)) {
      console.error(readFileSync(failure, 'utf8'));
      process.exit(1);
    }
  } else {
    writeFileSync(failure, 'The formatting of the staged files did not finish.\n');
    const problems = formatStaged();
    if (problems.length === 0) rmSync(failure);
    else writeFileSync(failure, `${problems.join('\n')}\n`);
  }
}
